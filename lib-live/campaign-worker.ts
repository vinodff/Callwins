import { randomUUID } from "node:crypto";
import { ApiError } from "../lib/domain";
import { campaignStats, nextCallingTime, type CampaignAttempt } from "../lib/live-campaign";
import { remoteAdminUpdate } from "../lib/remote";
import { CampaignConflict, campaignActor, campaignWorkspace, exclusion, nextDueCampaign, personalizedBrief,
  saveCampaign, scheduleNext, verifyAgent, type CampaignRow } from "./campaigns";
import { expireJobs, lineBusy, readJob } from "./hosted-store";
import { gatewayKey, hostedResultTarget, saveHostedResult, submitLiveCall } from "./workspace";

function pause(row:CampaignRow,message:string) {
  if (row.status==="running") row.status="paused";
  row.data.notice=message;
}

export function finishAttempt(row:CampaignRow,attempt:CampaignAttempt,now:number) {
  const recipient=row.data.recipients[row.data.active!];
  const delay=row.data.retryDelays?.[recipient.attempts.length-1];
  if (delay && attempt.status==="no-answer" && row.status!=="cancelled") {
    recipient.due=nextCallingTime(row.data,now+delay*60_000);
  }
  if (attempt.status==="unconfirmed") pause(row,"Receipt missing. Check the carrier history. This number will not be redialed automatically.");
  delete row.data.active;
  scheduleNext(row,now);
}

// Only the service-owned carrier row can authorize a no-answer retry. The
// workspace copy is useful for display, but its owner can edit the JSON.
async function reconcile(row:CampaignRow) {
  const recipient=row.data.recipients[row.data.active!];
  const attempt=recipient.attempts.at(-1)!;
  const key=gatewayKey(row.owner,attempt.id);
  const job=await readJob(key,"request_key");
  const now=Date.now();
  if (!job) {
    if (now-attempt.started<90_000) {scheduleNext(row,now);return;}
    attempt.status="unconfirmed";
    finishAttempt(row,attempt,now);
    return;
  }
  const input=JSON.parse(job.input);
  const target=hostedResultTarget(input.resultToken,key,input.phone,input.agentId);
  if (!target || target.campaignId!==row.id || target.id!==attempt.id || target.owner!==row.owner || input.phone!==recipient.phone) {
    attempt.status="unconfirmed";
    finishAttempt(row,attempt,now);
    return;
  }
  attempt.status=job.status;
  attempt.duration=job.status==="connected" && job.connected ? Math.max(0,Math.floor((now-job.connected)/1000)) : job.duration;
  if (job.charge) attempt.charge=job.charge;
  if (job.status==="failed" && !job.carrier) pause(row,job.summary || "Carrier unavailable. Check the calling line.");
  // Keep the workspace current even when nobody has a conversation open.
  const transcript=JSON.parse(job.transcript);
  await remoteAdminUpdate(row.owner,state=>{
    const call=state.liveCalls?.find(c=>c.id===attempt.id);
    if (!call || (call.status===job.status && call.gatewayId===job.id && call.duration===attempt.duration &&
        call.transcript.length>=transcript.length && (!job.charge || call.carrierCharge))) return false;
    return saveHostedResult(state,target,job.id,{...job,duration:attempt.duration,transcript,carrierCharge:job.charge});
  });
  if (["queued","ringing","connected"].includes(job.status)) {scheduleNext(row,now);return;}
  finishAttempt(row,attempt,now);
}

export async function processCampaign(row:CampaignRow) {
  await expireJobs();
  if (row.data.active!==undefined) {
    await reconcile(row);
    return saveCampaign(row);
  }
  if (row.status!=="running" || !row.data.confirmedAt) return;
  const now=Date.now();
  if (nextCallingTime(row.data,now)!==now || (row.data.stopAt!==undefined && now>=row.data.stopAt) || campaignStats(row).attempts>=row.data.maxAttempts) {
    scheduleNext(row,now);
    return saveCampaign(row);
  }
  if (await lineBusy()) {
    row.next_run=new Date(now+15_000).toISOString();
    return saveCampaign(row);
  }
  const [actor,state]=await Promise.all([campaignActor(row.owner),campaignWorkspace(row.owner)]);
  verifyAgent(row,state);
  const {data}=row;
  const index=data.recipients.findIndex(recipient=>{
    if (recipient.excluded || (recipient.attempts.length && recipient.due===undefined) || (recipient.due ?? 0)>now) return false;
    recipient.excluded=exclusion(state,row.owner,recipient,data.skipRecentDays,now);
    if (recipient.excluded) delete recipient.due;
    return !recipient.excluded;
  });
  if (index===-1) {
    scheduleNext(row,now);
    return saveCampaign(row);
  }
  const recipient=data.recipients[index];
  const agent=state.agents.find(a=>a.id===data.agentId)!;
  const brief=personalizedBrief(agent.brief,recipient);
  const id=randomUUID();
  data.active=index;
  delete recipient.due;
  recipient.attempts.push({id,status:"submitting",started:now,duration:0});
  scheduleNext(row,now);
  // Persist the attempt before any outbound side effect. A competing or
  // restarted worker can only reconcile this ID, never submit it again.
  const claimed=await saveCampaign(row);
  const current=claimed.data.recipients[index].attempts.at(-1)!;
  try {
    const call=await submitLiveCall(actor,{id,agentId:agent.id,phone:recipient.phone,name:recipient.name,callerId:data.callerId,confirmed:true,
      ...(data.followupWebsite ? {whatsapp:true,convoWins:true,website:data.followupWebsite} : {})},
      transform=>remoteAdminUpdate(row.owner,state=>{
        if (!state.liveCalls?.some(c=>c.id===id)) {
          verifyAgent(claimed,state);
          const time=Date.now();
          if ((data.stopAt!==undefined && time>=data.stopAt) || nextCallingTime(data,time)!==time) throw new ApiError("Calling hours ended before dispatch.",409);
        }
        return transform(state);
      }),fetch,{id:row.id,name:data.name,brief});
    current.status=call.status;
    if (call.status==="failed" && !call.gatewayId) {
      pause(claimed,call.summary || "The line declined this request.");
      finishAttempt(claimed,current,Date.now());
    }
  } catch (error) {
    // Ambiguous outcomes are checked via the original key on the next tick.
    if (error instanceof ApiError && error.status<500) {
      current.status="failed";
      pause(claimed,error.message);
      finishAttempt(claimed,current,Date.now());
    } else current.status="unconfirmed";
  }
  return saveCampaign(claimed);
}

export async function tickCampaigns() {
  const row=await nextDueCampaign();
  if (!row) return;
  try {await processCampaign(row);}
  catch (error) {
    // A revision conflict means the user or another worker already won.
    if (error instanceof CampaignConflict) return;
    if (error instanceof ApiError && error.status<500 && row.data.active===undefined) {
      pause(row,error.message);
      scheduleNext(row);
      await saveCampaign(row);
      return;
    }
    throw error;
  }
}
