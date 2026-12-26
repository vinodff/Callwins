import { createHash, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { upgradeWebSocket, waitUntil } from "@vercel/functions";
import { remoteAdminUpdate } from "../lib/remote";
import { hostedResultTarget, saveHostedResult } from "./workspace";
import { authorizeCampaignDial, campaignActor, campaignWorkspace } from "./campaigns";
import { hostedLookup } from "./voice-knowledge";
import { handoffEvent, warmTransfer } from "./handoff-carrier";
import { createHandoffDialogue } from "./handoff-dialogue";
import { availability, recordCallback } from "./handoff-workspace";
import { fetchVobizCharge } from "./carrier-charge";
import { listVobizCallerIds } from "./carrier-numbers";
import {
  attachMedia, callbackSignature, configFromEnv, dispatchCall, equal, hangupResult,
  openStatuses, parseJob, record, RequestError, streamXml, uuid,
  type Config, type JobInput, type Turn
} from "./gateway-protocol";
import { changeJob, expireJobs, readJob, reserveJob, type HostedJob } from "./hosted-store";
import { acceptStream, issueRestart, mediaMetric, recoverSilentCall, type MediaRoute } from "./hosted-media";
import { createSpeechProvider } from "./speech";
import { readCallReview } from "./review";
import { officeTrack } from "./room-tone";

// Leave time for the media handshake and final transcript writes on a 300s function.
const limitSeconds=240;
const headers={"Cache-Control":"private, no-store"};
const json=(body:unknown,status=200)=>Response.json(body,{status,headers});
const xml=(body:string)=>new Response(body,{headers:{...headers,"Content-Type":"application/xml; charset=utf-8"}});
const active=(row:HostedJob)=>openStatuses.includes(row.status);

function callback(config:Config,id:string,purpose:string) {
  return config.origin+"/api/voice/carrier/"+id+"/"+purpose+"?cap="+callbackSignature(config.token,id,purpose);
}

async function payload(request:Request, form=false):Promise<Record<string,unknown>> {
  const reader=request.body?.getReader();
  if (!reader) throw new RequestError(400,"Missing body.");
  const chunks:Uint8Array[]=[];
  let size=0;
  for (;;) {
    const {done,value}=await reader.read();
    if (done) break;
    if ((size+=value.length)>48000) throw new RequestError(413,"Body too large.");
    chunks.push(value);
  }
  const text=Buffer.concat(chunks).toString("utf8");
  if (form && !request.headers.get("content-type")?.startsWith("application/json")) {
    return Object.fromEntries(new URLSearchParams(text));
  }
  try {return record(JSON.parse(text));}
  catch {throw new RequestError(400,"Invalid JSON.");}
}

async function dispatch(config:Config,id:string,input:JobInput,target:ReturnType<typeof hostedResultTarget>) {
  if (target?.campaignId) {
    try {
      await authorizeCampaignDial(target.owner,target.campaignId,target.id,input.phone,input.agentId,input.callerId);
    } catch {
      const stopped=await changeJob(id,r=>r.status==="queued" ? {status:"failed",summary:"Campaign checks stopped this call before dialing."} : undefined);
      await syncResult(stopped,config);
      return;
    }
  }
  try {
    const response=await dispatchCall(config,input,id,(key,purpose)=>callback(config,key,purpose),limitSeconds,fetch);
    if (response.status>=400 && response.status<500) {
      const row=await changeJob(id,r=>r.status==="queued" ? {status:"failed",summary:"The carrier rejected the call request."} : undefined);
      await syncResult(row,config);
      return;
    }
    if (!response.ok) throw new Error("No dispatch confirmation");
    const {call_uuid:carrier}=record(await response.json());
    if (typeof carrier==="string" && uuid.test(carrier)) {
      await changeJob(id,r=>r.carrier ? undefined : {carrier});
    }
  } catch {
    // Only the original reservation can dial, even if the carrier response was lost.
    await changeJob(id,r=>r.status==="queued" ? {summary:"Waiting for carrier confirmation. Do not redial."} : undefined);
  }
}

async function queue(request:Request,config:Config,route:string) {
  if (process.env.TAALPOST_ENABLE_LIVE_CALLS!=="true") throw new RequestError(403,"Live calling is disabled.");
  const key=request.headers.get("idempotency-key");
  if (!key || !uuid.test(key)) throw new RequestError(400,"A UUID Idempotency-Key is required.");
  const input=parseJob(await payload(request));
  if (!input || !/^\+91\d{10}$/.test(input.phone) ||
    route!==(input.followup ? "jobs/actions" : input.property ? "jobs/property" : input.shop ? "jobs/shop" : "jobs")) {
    throw new RequestError(422,"Invalid call request.");
  }
  if (input.followup && !config.runFollowup) throw new RequestError(422,"Follow-ups are unavailable.","followup_unconfigured");
  if (!config.enabledLanguages?.includes(input.language)) throw new RequestError(422,"Voice unavailable.","voice_unconfigured");
  const resultToken=request.headers.get("x-callwins-result") ?? undefined;
  const target=hostedResultTarget(resultToken,key,input.phone,input.agentId);
  if (resultToken!==undefined && !target) {
    throw new RequestError(403,"Invalid call binding.");
  }
  const encoded=JSON.stringify({...input,resultToken});
  const fingerprint=createHash("sha256").update(JSON.stringify(input)).digest("hex");
  // A repeat must still return the original receipt during a carrier outage.
  const existing=await readJob(key,"request_key");
  if (existing) {
    if (existing.fingerprint!==fingerprint) throw new RequestError(409,"This request ID is already in use.");
    return json({id:existing.id},202);
  }
  const lines=await listVobizCallerIds(config.authId,config.authToken,fetch);
  if (!lines.includes(input.callerId || config.from)) throw new RequestError(422,"Line unavailable.","caller_id_unavailable");
  const job=await reserveJob({id:randomUUID(),input:encoded,fingerprint},key);
  if (job.created) waitUntil(dispatch(config,job.id,input,target).catch(()=>console.error("Carrier receipt update failed.")));
  return json({id:job.id},202);
}

async function notesFor(row:HostedJob) {
  const transcript:Turn[]=JSON.parse(row.transcript);
  if (row.status!=="completed" || !transcript.some(t=>t.speaker==="Contact")) {
    throw new RequestError(409,"A completed conversation is required.");
  }
  if (row.review) return row.review;
  const review=readCallReview(await createSpeechProvider().review?.(transcript,{property:!!JSON.parse(row.input).property}));
  if (!review) throw new RequestError(503,"Call notes unavailable.");
  const saved=await changeJob(row.id,r=>r.review ? undefined : {review});
  return saved.review;
}

async function statusFor(row:HostedJob,config:Config) {
  const {id}=row;
  let carrierCharge=row.charge ?? undefined;
  if (!active(row) && row.carrier && !carrierCharge) {
    const charge=await fetchVobizCharge(config.authId,config.authToken,row.carrier,fetch).catch(()=>undefined);
    if (charge) {
      carrierCharge=charge;
      await changeJob(id,r=>r.charge ? undefined : {charge});
    }
  }
  const duration=row.status==="connected" && row.connected ? Math.floor((Date.now()-row.connected)/1000) : row.duration;
  return {id,status:row.status,duration,summary:row.summary,transcript:JSON.parse(row.transcript) as Turn[],carrierCharge};
}

async function report(id:string,config:Config,notes:boolean) {
  await expireJobs();
  const row=await readJob(id);
  if (!row) throw new RequestError(404,"Call not found.");
  return json(notes ? {review:await notesFor(row)} : await statusFor(row,config));
}

async function syncResult(row:HostedJob,config:Config) {
  if (active(row)) return;
  const input=JSON.parse(row.input);
  const target=hostedResultTarget(input.resultToken,row.request_key,input.phone,input.agentId);
  if (!target) return;
  // Hangup, the last audio frame and the carrier charge can arrive out of order.
  // These retries only read the existing job and never dispatch a call.
  for (const pause of [750,3500,8000]) {
    await delay(pause);
    try {
      const latest=await readJob(row.id);
      if (!latest) return;
      const result=await statusFor(latest,config);
      await remoteAdminUpdate(target.owner,state=>saveHostedResult(state,target,row.id,result));
      if (input.property && latest.status==="completed" && result.transcript.some(t=>t.speaker==="Contact")) {
        const review=await notesFor(latest);
        if (review?.property) await remoteAdminUpdate(target.owner,state=>saveHostedResult(state,target,row.id,result,review));
      }
      if (!latest.carrier || result.carrierCharge || result.status!=="completed") return;
    } catch {
      console.error("Hosted call result sync failed.");
    }
  }
}

function hostedHandoff(job:HostedJob,config:Config) {
  const input=JSON.parse(job.input) as JobInput & {resultToken?:string};
  const target=hostedResultTarget(input.resultToken,job.request_key,input.phone,input.agentId);
  if (!target) return;
  const from=input.callerId || config.from;
  const available=async ()=>{
    const [state]=await Promise.all([campaignWorkspace(target.owner),campaignActor(target.owner)]);
    const policy=availability(state,target,from,new Date());
    if (job.handoff || Date.now()-(job.connected ?? 0)>(limitSeconds-45)*1000) return {callbacks:policy.callbacks,number:undefined};
    return policy;
  };
  return createHandoffDialogue({
    available,
    async callback(context,when,signal) {
      await campaignActor(target.owner);
      await remoteAdminUpdate(target.owner,state=>{
        signal.throwIfAborted();
        return recordCallback(state,target,context,when,new Date());
      });
    },
    transfer(number,context,signal) {
      const attempt=warmTransfer({job,config,from,number,context,signal,limit:limitSeconds,
        callback:purpose=>callback(config,job.id,purpose),authorized:async()=>(await available()).number===number});
      waitUntil(attempt.catch(()=>false));
      return attempt;
    }
  });
}

function media(id:string,config:Config,route:MediaRoute) {
  const resuming=route==="resume";
  return upgradeWebSocket(ws=>acceptStream(ws,id,route,job=>{
    let pending=Promise.resolve();
    let finalWrite:HostedJob|undefined;
    const turns:Turn[]=JSON.parse(job.transcript);
    function save(failed:boolean) {
      const transcript=JSON.stringify(turns);
      pending=pending.then(async()=>{
        const saved=await changeJob(id,row=>{
          const patch={transcript};
          if (!failed || !active(row)) return patch;
          return {...patch,status:"failed",duration:Math.round((Date.now()-(row.connected ?? Date.now()))/1000),
            summary:"The audio or speech service failed."};
        });
        if (!active(saved)) finalWrite=saved;
      }).catch(()=>console.error("Call transcript update failed."));
    }
    const limit=Math.max(1,limitSeconds-Math.ceil((Date.now()-job.connected!)/1000));
    const language=job.handoff?.language;
    const resume=language==="Telugu" ? "టీమ్‌తో కనెక్ట్ కాలేదండి. నేను లైన్లోనే ఉన్నా. మీకు ఎలా హెల్ప్ చేయను?" :
      language==="Hindi" ? "टीम से बात नहीं हो पाई। मैं यहीं हूँ, बताइए।" :
      "I couldn’t connect the team. I’m still here. What would you like to do?";
    const mediaJob=resuming ? {...job,input:JSON.stringify({...JSON.parse(job.input),language})} : job;
    attachMedia(ws,mediaJob,createSpeechProvider(),turn=>{ turns.push(turn);save(false); },
      ()=>save(true),config.runFollowup,config.enabledLanguages,limit,hostedHandoff(job,config),hostedLookup(job),resuming ? resume : undefined);
    ws.once("close",()=>waitUntil(pending.then(async()=>{
      if (finalWrite) await syncResult(finalWrite,config);
    })));
  }),{maxPayload:32768});
}

function audioXml(config:Config,job:HostedJob,route:"media"|"reconnected") {
  const remaining=Math.max(1,limitSeconds-Math.ceil((Date.now()-job.connected!)/1000));
  return xml(streamXml(callback(config,job.id,route).replace(/^https:/,"wss:"),remaining,callback(config,job.id,"stream-status")));
}

const streamEvents=new Set(["StartStream","DegradedStream","DroppedStream","StopStream","PlayedStream","ClearedAudio"]);

async function carrier(request:Request,config:Config,id:string,purpose:string) {
  const cap=new URL(request.url).searchParams.get("cap") ?? "";
  if (!uuid.test(id) || !equal(cap,callbackSignature(config.token,id,purpose))) throw new RequestError(403,"Invalid callback.");
  if ((purpose==="media" || purpose==="resume" || purpose==="reconnected") && request.method==="GET" && request.headers.get("upgrade")?.toLowerCase()==="websocket") {
    return media(id,config,purpose);
  }
  const transfer=["staff-answer","staff-key","staff-end","staff-room","customer-join","customer-room"].includes(purpose);
  if (request.method!=="POST" || !transfer && !["ring","answer","hangup","stream-status","restart"].includes(purpose)) throw new RequestError(405,"Invalid callback method.");
  const data=await payload(request,true);
  const carrier=data.CallUUID;
  if (typeof carrier!=="string" || !uuid.test(carrier)) throw new RequestError(400,"Missing carrier reference.");
  if (purpose==="stream-status") {
    // Diagnostics only. A status webhook never confirms playback or authorizes an action.
    const event=String(data.Event);
    if (streamEvents.has(event) && event!=="PlayedStream" && event!=="ClearedAudio") {
      const row=await readJob(id);
      if (row?.carrier!==carrier) throw new RequestError(403,"Unexpected call.");
      mediaMetric(event,row.media_restart==="issued" ? "reconnected" : "media");
    }
    return json({received:true});
  }
  if (purpose==="restart") return audioXml(config,await issueRestart(id,carrier),"reconnected");
  if (transfer) return xml(await handoffEvent(id,purpose,carrier,data,key=>callback(config,id,key),limitSeconds));
  const job=await changeJob(id,row=>{
    if (row.carrier && row.carrier!==carrier) throw new RequestError(403,"Unexpected call.");
    if (!active(row)) return;
    if (purpose==="ring") return row.status==="queued" ? {carrier,status:"ringing",summary:""} : undefined;
    if (purpose==="answer") return row.connected ? undefined : {carrier,status:"connected",connected:Date.now(),summary:""};
    const {status,connectedSeconds}=hangupResult(data,row.connected);
    const duration=connectedSeconds ?? (row.connected ? Math.round((Date.now()-row.connected)/1000) : 0);
    if (row.connected && row.media_claimed===false && row.transcript==="[]") {
      return {carrier,status:"failed",duration,summary:"The phone connected but the carrier audio stream did not start."};
    }
    return {carrier,status,duration,summary:row.handoff?.phase==="joined" ?
      "A team member accepted and joined the call." : "Carrier reported "+status+"."};
  });
  if (purpose==="hangup") waitUntil(syncResult(job,config));
  if (purpose!=="answer") return json({received:true});
  if (job.status!=="connected" || job.media_claimed) return xml("<Response><Hangup/></Response>");
  waitUntil(recoverSilentCall(job,config,callback(config,id,"restart")).catch(()=>mediaMetric("watchdog_failed","media")));
  return audioXml(config,job,job.media_restart==="issued" ? "reconnected" : "media");
}

export async function hostedGateway(request:Request,path:string[]) {
  try {
    if (process.env.CALLWINS_HOSTED_VOICE!=="true") return json({error:"Gateway disabled."},404);
    const config=configFromEnv();
    const route=path.join("/");
    if (request.method==="GET" && route==="health") {
      const response=json({ok:true});
      response.headers.set("X-CallWins-Ambience",officeTrack() ? "ready" : "unavailable");
      return response;
    }
    if (path.length===3 && path[0]==="carrier") return await carrier(request,config,path[1],path[2]);
    if (!equal(request.headers.get("authorization") ?? "","Bearer "+config.token)) return json({error:"Unauthorized."},401);
    if (request.method==="GET" && route==="caller-ids") {
      const callerIds=await listVobizCallerIds(config.authId,config.authToken,fetch);
      return json({callerIds,defaultCallerId:callerIds.includes(config.from) ? config.from : undefined});
    }
    if (request.method==="POST" && /^jobs(\/(property|shop|actions))?$/.test(route)) return await queue(request,config,route);
    if (path[0]==="jobs" && uuid.test(path[1] ?? "")) {
      if (request.method==="GET" && path.length===2) return await report(path[1],config,false);
      if (request.method==="POST" && path.length===3 && path[2]==="review") return await report(path[1],config,true);
    }
    return json({error:"Not found."},404);
  } catch (error) {
    if (error instanceof RequestError) return json({error:error.message,reason:error.reason},error.status);
    console.error("Hosted voice operation failed",path[0],error instanceof Error ? error.name : "Unknown");
    return json({error:"The voice service is temporarily unavailable."},503);
  }
}
