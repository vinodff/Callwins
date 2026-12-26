import { randomUUID } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import { escapeXml, RequestError, streamXml, uuid, type Config } from "./gateway-protocol";
import { changeJob, readJob, type HostedJob } from "./hosted-store";
import type { HandoffContext } from "./handoff-workspace";

export interface TransferState extends HandoffContext {
  room:string;
  number:string;
  staff?:string;
  phase:"dialing"|"prompt"|"accepted"|"ready"|"redirecting"|"joining"|"joined"|"failed"|"resuming"|"resumed";
  deadline:number;
}
type Purpose="staff-answer"|"staff-key"|"staff-end"|"staff-room"|"customer-join"|"customer-room"|"resume";
type Callback=(purpose:Purpose)=>string;
const hangup="<Response><Hangup/></Response>";
const empty="<Response/>";
const isLive=(job:HostedJob)=>job.status==="connected" && !!job.carrier && !!job.connected && job.media_claimed;
const room=(state:TransferState,callback:Callback,staff:boolean)=>
  '<Response><Conference stayAlone="'+staff+'" startConferenceOnEnter="true" endConferenceOnExit="true" '+
  'callbackUrl="'+escapeXml(callback(staff ? "staff-room" : "customer-room"))+'" callbackMethod="POST">'+
  escapeXml(state.room)+'</Conference><Hangup/></Response>';

// Called only after the gateway verifies the per-job, per-purpose callback
// capability. A Gather result alone isn't evidence that the human joined.
export async function handoffEvent(id:string,purpose:string,carrier:string,data:Record<string,unknown>,
  callback:Callback,limit:number,update=changeJob) {
  let xml=hangup;
  const deny=()=>new RequestError(403,"Invalid transfer callback.");
  await update(id,row=>{
    xml=hangup;
    const state=row.handoff;
    if (!state) throw deny();
    if (!isLive(row)) return;
    const now=Date.now();
    const expired=now>=state.deadline;
    const phase=(phase:TransferState["phase"])=>({handoff:{...state,phase}});
    if (purpose==="customer-join") {
      if (row.carrier!==carrier) throw deny();
      if (state.phase==="redirecting" && !expired) {
        xml=room(state,callback,false);
        return phase("joining");
      }
      // An attended party can leave while Vobiz is fetching the redirect XML.
      // Reattach the customer to the original conversation exactly once.
      const seconds=limit-Math.ceil((now-row.connected!)/1000);
      if (["redirecting","failed"].includes(state.phase) && seconds>=10) {
        xml=streamXml(callback("resume").replace(/^https:/,"wss:"),seconds);
        return phase("resuming");
      }
      if (state.phase==="joining") xml=room(state,callback,false);
      return;
    }
    if (purpose==="customer-room" || purpose==="staff-room") {
      const customer=purpose==="customer-room";
      if (carrier!==(customer ? row.carrier : state.staff) || data.ConferenceName!==state.room) throw deny();
      xml=empty;
      if (data.ConferenceAction==="enter") {
        if (customer && state.phase==="joining" && String(data.ConferenceFirstMember)==="false") return phase("joined");
        if (!customer && state.phase==="accepted" && !expired) return phase("ready");
      }
      if (data.ConferenceAction==="exit" && !customer && !["joined","resuming","resumed"].includes(state.phase)) return phase("failed");
      return;
    }
    if (state.staff && state.staff!==carrier || carrier===row.carrier) throw deny();
    if (!state.staff && (typeof data.To!=="string" || data.To.replace(/^\+/,"")!==state.number.slice(1))) throw deny();
    if (purpose==="staff-end") {
      xml=empty;
      if (!["joined","resuming","resumed","failed"].includes(state.phase)) return phase("failed");
      return;
    }
    if (expired) return;
    if (purpose==="staff-answer" && (state.phase==="dialing" || state.phase==="prompt")) {
      xml='<Response><Gather inputType="dtmf" numDigits="1" executionTimeout="6" redirect="true" method="POST" action="'+
        escapeXml(callback("staff-key"))+'"><Speak>CallWins. '+escapeXml(state.language)+". "+
        escapeXml(state.topic)+'. Press one to speak with the caller.</Speak></Gather><Hangup/></Response>';
      return {handoff:{...state,staff:carrier,phase:"prompt"}};
    }
    if (purpose==="staff-key" && state.staff===carrier && state.phase==="prompt") {
      if (data.Digits!=="1") return phase("failed");
      xml=room(state,callback,true);
      return phase("accepted");
    }
  });
  return xml;
}

interface Carrier {
  config:Config;
  job:HostedJob;
  from:string;
  number:string;
  context:HandoffContext;
  callback:Callback;
  limit:number;
  signal:AbortSignal;
  authorized:()=>Promise<boolean>;
}
const services={update:changeJob,read:readJob,send:fetch,wait:(signal:AbortSignal)=>pause(900,undefined,{signal})};

// Keep the customer stream running until the verified staff leg is in its
// private room. A separate outbound request requires two carrier channels.
export async function warmTransfer(input:Carrier,io=services) {
  const {config,job,from,number,context,callback,limit,signal,authorized}=input;
  const {id}=job;
  const url="https://api.vobiz.ai/api/v1/Account/"+encodeURIComponent(config.authId)+"/Call/";
  const headers={"X-Auth-ID":config.authId,"X-Auth-Token":config.authToken,"Content-Type":"application/json"};
  const room="cw"+randomUUID().replaceAll("-","");
  const deadline=Date.now()+30_000;
  const remaining=()=>limit-Math.ceil((Date.now()-(job.connected ?? 0))/1000);
  if (!isLive(job) || !uuid.test(job.carrier!) || remaining()<45 || number===from ||
      !/^\+91[6-9]\d{9}$/.test(number) || signal.aborted || !await authorized()) return false;
  let redirecting=false;
  try {
    const reserved=await io.update(id,row=>!signal.aborted && !row.handoff && isLive(row) && row.carrier===job.carrier
      ? {handoff:{...context,room,number,deadline,phase:"dialing"}} : undefined);
    if (reserved.handoff?.room!==room || signal.aborted) return false;
    const request=await io.send(url,{
      method:"POST",headers,redirect:"error",signal:AbortSignal.any([signal,AbortSignal.timeout(6000)]),
      body:JSON.stringify({to:number,from,answer_url:callback("staff-answer"),answer_method:"POST",
        hangup_url:callback("staff-end"),hangup_method:"POST",ring_timeout:14,time_limit:remaining()})
    });
    if (!request.ok) return false;
    // Some accounts return only a request_uuid. Bind the leg on its authenticated
    // answer in that case. A request UUID must never be used to hang up a call.
    const response=await request.json();
    const staff=response.call_uuid;
    if (typeof staff==="string" && uuid.test(staff) && staff!==job.carrier) {
      await io.update(id,row=>row.handoff?.phase==="dialing" && row.handoff.room===room ?
        {handoff:{...row.handoff,staff}} : undefined);
    }
    while (!signal.aborted && Date.now()<deadline) {
      await io.wait(signal);
      const row=await io.read(id);
      if (!row || !isLive(row) || row.handoff?.room!==room || row.handoff.phase==="failed") return false;
      if (row.handoff.phase!=="ready") continue;
      if (!await authorized() || signal.aborted) return false;
      const locked=await io.update(id,current=>isLive(current) && current.handoff?.room===room &&
        current.handoff.phase==="ready" && current.carrier===job.carrier && !signal.aborted && Date.now()<deadline ?
        {handoff:{...current.handoff,phase:"redirecting",deadline:Date.now()+10_000}} : undefined);
      if (locked.handoff?.phase!=="redirecting" || signal.aborted) return false;
      const transfer=await io.send(url+job.carrier+"/",{
        method:"POST",headers,redirect:"error",signal:AbortSignal.timeout(6000),
        body:JSON.stringify({legs:"aleg",aleg_url:callback("customer-join"),aleg_method:"POST"})
      });
      if (!transfer.ok) return false;
      // A 2xx acknowledges the redirect, not a joined call. Only the customer
      // conference event can mark the transfer joined. The socket normally
      // closes here as the carrier changes XML instructions.
      const until=Date.now()+7000;
      while (!signal.aborted && Date.now()<until) {
        await io.wait(signal).catch(()=>undefined);
        const latest=await io.read(id);
        if (latest?.handoff?.phase==="joined") {redirecting=true;return true;}
        if (latest?.handoff?.phase==="failed") return false;
      }
      redirecting=signal.aborted;
      return false;
    }
    return false;
  } catch {
    return false;
  } finally {
    if (!redirecting) {
      const stopped=await io.update(id,row=>row.handoff?.room===room &&
        !["joined","joining","resuming","resumed"].includes(row.handoff.phase) ?
        {handoff:{...row.handoff,phase:"failed"}} : undefined).catch(()=>undefined);
      const state=stopped?.handoff;
      if (state?.room===room && state.phase==="failed" && state.staff && state.staff!==job.carrier && uuid.test(state.staff)) {
        await io.send(url+state.staff+"/",{method:"DELETE",headers,redirect:"error",signal:AbortSignal.timeout(3000)})
          .catch(()=>undefined);
      }
    }
  }
}
