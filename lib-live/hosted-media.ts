import { setTimeout as delay } from "node:timers/promises";
import { waitUntil } from "@vercel/functions";
import { WebSocket, type RawData } from "ws";
import { record, RequestError, streamStart, uuid, type Config } from "./gateway-protocol";
import { changeJob, type HostedJob } from "./hosted-store";

export type MediaRoute="media"|"reconnected"|"resume";
const restartAfter=4500;
const restartDeadline=8000;

export function mediaMetric(event:string,route:MediaRoute,ms?:number) {
  if (process.env.CALLWINS_VOICE_METRICS==="true") {
    console.info(JSON.stringify({component:"callwins.media",event,route,ms}));
  }
}

function waitingForAudio(row:HostedJob,carrier:string) {
  return row.status==="connected" && row.carrier===carrier && row.connected!==null &&
    !row.media_claimed && !row.handoff && row.transcript==="[]";
}

// A successful HTTP upgrade only opens a socket. The carrier may still be
// silent. The first validated start wins a revision-checked database write.
export async function claimStream(id:string,carrier:string,route:MediaRoute,alive:()=>boolean,update=changeJob) {
  const claim=()=>update(id,row=>{
    if (!alive() || row.status!=="connected" || !row.connected || row.carrier!==carrier) {
      throw new RequestError(409,"Inactive stream");
    }
    if (route==="resume") {
      if (row.handoff?.phase!=="resuming") throw new RequestError(409,"Resume unavailable");
      return {handoff:{...row.handoff,phase:"resumed"}};
    }
    const replacement=row.media_restart==="issued";
    if (!waitingForAudio(row,carrier) || replacement!==(route==="reconnected")) {
      throw new RequestError(409,"Stream unavailable");
    }
    // A slow original start can arrive while Vobiz is processing the redirect.
    // Give the callback a bounded window, then atomically fence it out.
    if (row.media_restart==="requested") {
      if (Date.now()<row.connected+restartDeadline) return;
      return {media_claimed:true,media_restart:"declined"};
    }
    return {media_claimed:true};
  });
  const job=await claim();
  if (job.media_restart==="requested" && route==="media") {
    await delay(Math.max(0,job.connected!+restartDeadline-Date.now()));
    const late=await claim();
    if (!late.media_claimed) throw new RequestError(409,"Stream not claimed");
    return late;
  }
  return job;
}

// Only redirect the existing, answered A-leg. There is no destination number
// and no create-call endpoint here. A later or duplicate watchdog loses the CAS.
export async function recoverSilentCall(job:HostedJob,config:Config,answerUrl:string,
  io={update:changeJob,send:fetch,wait:async (ms:number)=>{await delay(ms);}}) {
  const {carrier,connected,id}=job;
  if (!carrier || !uuid.test(carrier) || !connected || !waitingForAudio(job,carrier) || job.media_restart) return;
  await io.wait(Math.max(0,connected+restartAfter-Date.now()));
  let won=false;
  const reserved=await io.update(id,row=>{
    won=waitingForAudio(row,carrier) && !row.media_restart && row.connected===connected &&
      Date.now()-connected<restartDeadline && process.env.TAALPOST_ENABLE_LIVE_CALLS==="true";
    return won ? {media_restart:"requested"} : undefined;
  });
  if (!won || reserved.media_restart!=="requested") return;
  const decline=()=>io.update(id,row=>waitingForAudio(row,carrier) && row.media_restart==="requested" ?
    {media_restart:"declined"} : undefined);
  if (Date.now()-connected>=restartDeadline || process.env.TAALPOST_ENABLE_LIVE_CALLS!=="true") {
    await decline();
    return;
  }
  mediaMetric("restart_requested","media",Date.now()-connected);
  const url="https://api.vobiz.ai/api/v1/Account/"+encodeURIComponent(config.authId)+"/Call/"+carrier+"/";
  try {
    const response=await io.send(url,{method:"POST",redirect:"error",signal:AbortSignal.timeout(3200),
      headers:{"X-Auth-ID":config.authId,"X-Auth-Token":config.authToken,"Content-Type":"application/json"},
      body:JSON.stringify({legs:"aleg",aleg_url:answerUrl,aleg_method:"POST"})});
    if (response.ok) return;
    mediaMetric("restart_declined","media");
  } catch {
    // Delivery is ambiguous. Still accept a delayed signed callback, never POST again.
    mediaMetric("restart_uncertain","media");
    return;
  }
  await decline();
}

export function issueRestart(id:string,carrier:string,update=changeJob) {
  return update(id,row=>{
    if (!waitingForAudio(row,carrier) || (row.media_restart!=="requested" && row.media_restart!=="issued") ||
        Date.now()-row.connected!>restartDeadline+4000) throw new RequestError(409,"Restart unavailable");
    if (row.media_restart==="issued") return;
    return {media_restart:"issued"};
  });
}

// Install listeners synchronously in the upgrade handler, before any database
// I/O. Keep a bounded set of early frames in order while the claim commits.
export function acceptStream(ws:WebSocket,id:string,route:MediaRoute,attach:(job:HostedJob)=>void,update=changeJob) {
  const opened=Date.now();
  const frames:RawData[]=[];
  let bytes=0,ended=false;
  const alive=()=>!ended && ws.readyState===WebSocket.OPEN;
  const metric=(name:string)=>mediaMetric(name,route,Date.now()-opened);
  function cleanup() {
    ended=true;
    clearTimeout(timer);
    ws.off("message",receive);
    ws.off("close",closed);
  }
  function closed() {
    if (!ended) metric("closed_before_start");
    cleanup();
  }
  function reject(reason:string) {
    if (ended) return;
    metric(reason);
    cleanup();
    if (ws.readyState===WebSocket.OPEN) ws.close(1011,"Media startup failed");
  }
  async function begin(carrier:string) {
    const job=await claimStream(id,carrier,route,alive,update);
    if (alive()) {
      try {
        attach(job);
      } catch {
        reject("attach_failed");
      }
    }
    if (!alive()) {
      // No frames were delivered. Only undo our own winning PATCH.
      await update(id,row=>{
        if (row.revision!==job.revision || row.status!=="connected") return;
        if (route==="resume" && row.handoff) return {handoff:{...row.handoff,phase:"resuming"}};
        return {media_claimed:false};
      });
      return;
    }
    cleanup();
    ws.off("error",closed);
    metric("started");
    for (const data of frames) {
      if (ws.readyState!==WebSocket.OPEN) break;
      ws.emit("message",data,false);
    }
    frames.length=0;
  }
  function receive(data:RawData,binary:boolean) {
    if (!alive()) return;
    // Cover the full redirect grace window at 50 packets/s plus database latency.
    if (binary || !Buffer.isBuffer(data) || (bytes+=data.length)>192*1024 || frames.length>=256) {
      reject("invalid_frames");
      return;
    }
    if (frames.length) {frames.push(data);return;}
    try {
      const event=record(JSON.parse(data.toString()));
      if (event.event==="connected") return;
      const {callId}=streamStart(event);
      frames.push(data);
      metric("start_received");
      waitUntil(begin(callId).catch(()=>reject("claim_failed")));
    } catch {reject("invalid_start");}
  }
  const timer=setTimeout(()=>reject(frames.length ? "claim_timeout" : "start_timeout"),9000);
  ws.once("error",closed);
  ws.once("close",closed);
  ws.on("message",receive);
  metric("socket_open");
  // A control frame exercises both directions without synthesizing speech or
  // sending application audio before the carrier/format binding is verified.
  ws.once("pong",()=>{if (!ended) metric("pong");});
  ws.ping();
}
