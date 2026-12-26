import { timingSafeEqual } from "node:crypto";
import { ApiError, intakeCallback, phoneNumber } from "../lib/domain";
import { remoteAdminUpdate, remoteLeadOwner, remoteMode, remoteOwnerEmail } from "../lib/remote";
import type { Workspace } from "../lib/types";
import { liveCapabilities, submitLiveCall } from "./workspace";
import type { WorkspaceChange } from "./recipients";

function matches(actual:string|null,expected:string|undefined) {
  if (!actual || !expected || expected.length<32) return false;
  const a=Buffer.from(actual),b=Buffer.from(expected);
  return a.length===b.length && timingSafeEqual(a,b);
}

// An ordinary lead webhook has no authority to spend carrier credit. Only
// an explicitly configured workspace/agent and a separate server token can.
export async function dispatchLeadCallback(agentId:string,secret:string,token:string|null,data:Record<string,unknown>,key:string|undefined) {
  if (!matches(token,process.env.CALLWINS_LIVE_LEAD_TOKEN) || !remoteMode()) {
    throw new ApiError("Automatic callbacks are unavailable for this integration.",403);
  }
  const owner=await remoteLeadOwner(secret);
  if (process.env.CALLWINS_LIVE_LEAD_ROUTE!==owner+"/"+agentId) throw new ApiError("Automatic callbacks are disabled for this agent.",403);
  if (data.permissionToCall!==true || data.callNow!==true) throw new ApiError("Confirm permission for an immediate call.");
  const email=await remoteOwnerEmail(owner);
  if (!email) throw new ApiError("A verified operator is required.",403);
  const actor={id:owner,email,name:"Lead callback",trustedIdentity:true};
  const update:WorkspaceChange=transform=>remoteAdminUpdate(owner,(state:Workspace)=>{
    if (!matches(secret,state.leadSecret)) throw new ApiError("Invalid intake credentials.",401);
    return transform(state);
  });
  const phone=phoneNumber(data.phone);
  let callbackId="";
  const state=await update(current=>{
    if (!liveCapabilities(actor,current).numbers.includes(phone)) throw new ApiError("The callback number is not approved.",403);
    const {lead,created}=intakeCallback(current,agentId,data,key);
    callbackId=lead.id;
    if (!created) return false;
  });
  const lead=state.callbackLeads?.find(item=>item.id===callbackId);
  if (!lead) throw new ApiError("The callback request could not be saved.",503);
  if (!state.liveCalls?.some(call=>call.id===lead.id) && Date.now()-Date.parse(lead.permissionAt)>120_000) {
    throw new ApiError("The immediate callback window expired. Review the request in Instant leads.",409);
  }
  // Reuse the intake ID across concurrent requests, timeouts and webhook replays.
  // A caller can never pass a retry command, caller ID or follow-up grant here.
  const call=await submitLiveCall(actor,{action:"queue",id:lead.id,agentId,name:lead.name,phone,confirmed:true,whatsapp:false},update);
  return {simulated:false,callbackId:lead.id,callId:call.id,status:call.status};
}
