import { remoteAdminRequest } from "../lib/remote";
import type { LiveCallReview, LiveCarrierCharge } from "../lib/types";
import type { TransferState } from "./handoff-carrier";
import { RequestError, uuid, type Row } from "./gateway-protocol";

const table="/rest/v1/callwins_voice_jobs";
export interface HostedJob extends Row {
  request_key:string;
  revision:number;
  media_claimed:boolean;
  media_restart?:"requested"|"issued"|"declined"|null;
  review:LiveCallReview|null;
  charge:LiveCarrierCharge|null;
  handoff?:TransferState|null;
}
type JobPatch=Partial<Pick<HostedJob,"transcript"|"status"|"connected"|"carrier"|"summary"|"media_claimed"|"media_restart"|"duration"|"review"|"charge"|"handoff">>;
async function firstRow(response:Response):Promise<HostedJob|undefined> {
  if (!response.ok) throw new RequestError(503,"The call store is unavailable.");
  const rows:HostedJob[]=await response.json();
  return rows[0];
}

export async function readJob(id:string, field:"id"|"request_key"="id") {
  if (!uuid.test(id)) throw new RequestError(400,"Invalid job identifier.");
  return firstRow(await remoteAdminRequest(table+"?"+field+"=eq."+id,"GET"));
}

// Ring, answer, audio and hangup can run in different regions. Re-evaluate
// each transition against the winning revision instead of replacing its data.
export async function changeJob(id:string, change:(row:HostedJob)=>JobPatch|undefined):Promise<HostedJob> {
  for (let attempt=0;attempt<6;attempt++) {
    const row=await readJob(id);
    if (!row) throw new RequestError(404,"Call not found.");
    const patch=change(row);
    if (!patch) return row;
    const updated=await firstRow(await remoteAdminRequest(table+"?id=eq."+id+"&revision=eq."+row.revision,
      "PATCH",{...patch,revision:row.revision+1},true));
    if (updated) return updated;
  }
  throw new RequestError(503,"Call state is busy. Refresh the call.");
}

export async function expireJobs() {
  const cutoff=Date.now()-360_000;
  const stale=await firstRow(await remoteAdminRequest(table+"?status=in.(queued,ringing,connected)&created=lt."+cutoff,"GET"));
  if (stale) await changeJob(stale.id,row=>["queued","ringing","connected"].includes(row.status) ?
    {status:"failed",summary:"Carrier confirmation expired. Check the call record before trying again."} : undefined);
}

export async function lineBusy() {
  return !!(await firstRow(await remoteAdminRequest(table+"?select=id&status=in.(queued,ringing,connected)&limit=1","GET")));
}

export async function reserveJob(job:Pick<HostedJob,"id"|"input"|"fingerprint">, key:string) {
  await expireJobs();
  const result=await remoteAdminRequest(table,"POST",{...job,request_key:key,created:Date.now(),status:"queued"});
  if (result.ok) return {id:job.id,created:true};
  if (result.status!==409) throw new RequestError(503,"Unable to reserve the calling line.");
  const existing=await readJob(key,"request_key");
  if (!existing) throw new RequestError(429,"The line is in use.","channels_in_use");
  if (existing.fingerprint!==job.fingerprint) throw new RequestError(409,"This request ID is already in use.");
  return {id:existing.id,created:false};
}
