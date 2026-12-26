import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { ApiError, field, phoneNumber, record } from "../lib/domain";
import { recordPropertyFollowUp } from "../lib/property";
import { readPropertyProject } from "../lib/property-data";
import { readShopFacts } from "../lib/shop-facts";
import { readProductFacts } from "../lib/product-facts";
import { isRoomTone } from "../lib/types";
import { queueCarrierCall } from "../lib/telephony-gateway";
import { carrierStatuses, type CarrierStatus, type LiveCall, type LiveCallView, type LiveCarrierCharge, type Profile, type Workspace } from "../lib/types";
import { readCarrierCharge } from "./carrier-charge";
import { ensureContactAllowsCalls, fixedTestOperator, readRecipients, type WorkspaceChange } from "./recipients";
import { readCallReview } from "./review";
import { readAction, signAction, type ActionGrant } from "./action-tokens";
import { requireConvoWins, bridgeReady } from "./convowins";
import { needsPilotChoice, requireCallLink } from "./pilot-whatsapp";
import { whatsAppEnabled } from "./whatsapp";

export type LiveOperator = Profile & {trustedIdentity:boolean};
const csvValues = (value?:string) => (value || "").split(",").map(s => s.trim()).filter(Boolean);
const terminal = (status:LiveCall["status"]) => ["completed","failed","busy","no-answer"].includes(status);
const jobIdPattern = /^[a-zA-Z0-9_-]{1,128}$/;
const requestIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function conversationDuration(status:LiveCall["status"], duration:number) {
  // Older gateways could include elapsed ringing time on these outcomes.
  return status==="busy" || status==="no-answer" ? 0 : duration;
}

export function gatewayUrl() {
  let url:URL;
  try { url = new URL(process.env.TAALPOST_TELEPHONY_URL || ""); }
  catch { throw new ApiError("The live telephony gateway URL is missing or invalid.",503); }
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) throw new ApiError("Configure a credential-free HTTPS gateway URL.",503);
  if ((process.env.TAALPOST_TELEPHONY_TOKEN || "").length<32) throw new ApiError("Configure a telephony gateway token of at least 32 characters.",503);
  return url;
}
export function canManageLiveRecipients(user:LiveOperator) {
  const email=user.email.trim().toLowerCase();
  if (!user.trustedIdentity || !email || email.endsWith("@demo.invalid")) return false;
  if (!fixedTestOperator(user.id) && !csvValues(process.env.TAALPOST_LIVE_OPERATOR_EMAILS).some(e=>e.toLowerCase()===email)) return false;
  if (process.env.TAALPOST_ENABLE_LIVE_CALLS !== "true") return false;
  try {
    gatewayUrl();
    return true;
  } catch { return false; }
}
export function liveCapabilities(user:LiveOperator, workspace?:Workspace) {
  const canManageRecipients = canManageLiveRecipients(user);
  const numbers = canManageRecipients ? readRecipients(user.id,workspace) : [];
  return {enabled:numbers.length>0,canManageRecipients,numbers,
    ...(canManageRecipients && fixedTestOperator(user.id) ? {fixedRecipient:true} : {}),
    ...(canManageRecipients && process.env.TAALPOST_CALL_ACTIONS_URL ? {callActions:{whatsapp:process.env.CALLWINS_DISABLE_WHATSAPP!=="true" && whatsAppEnabled(user.id),visits:true,...(bridgeReady()?{convoWins:true}:{})}} : {})};
}
function requireOperator(user:LiveOperator) {
  if (!canManageLiveRecipients(user)) throw new ApiError("Live calling is unavailable for this account.",403);
}
function findCall(state:Workspace,id:string) {
  const call=state.liveCalls?.find(c=>c.id.toLowerCase()===id);
  if (!call) throw new ApiError("Live call not found.",404);
  return call;
}
function readId(value:unknown) {
  if (typeof value!=="string" || !requestIdPattern.test(value)) throw new ApiError("Supply a valid call request ID.");
  return value.toLowerCase();
}
export function gatewayKey(owner:string, id:string) {
  const digest=createHash("sha256").update(JSON.stringify([owner,id])).digest();
  digest[6]=(digest[6] & 15) | 64;
  digest[8]=(digest[8] & 63) | 128;
  const hex=digest.subarray(0,16).toString("hex");
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join("-");
}
export function presentLiveCall(c:LiveCall,owner?:string):LiveCallView {
  const {id,agentId,agentName,language,name,phone,callerId,createdAt,status,duration,transcript,summary}=c;
  return {id,agentId,agentName,language,name,phone,callerId,createdAt,status,duration:conversationDuration(status,duration),transcript,summary,
    ...(c.campaignId ? {campaignId:c.campaignId,campaignName:c.campaignName} : {}),
    review:readCallReview(c.review) ?? undefined,carrierCharge:owner ? readVerifiedCarrierCharge(owner,c) : undefined,
    hasReceipt:!!c.gatewayId,retryAt:c.dispatchLeaseUntil};
}
function chargeProof(key:string,owner:string,call:LiveCall,charge:LiveCarrierCharge) {
  return createHmac("sha256",key).update(JSON.stringify(["live-call-charge-v1",owner,call.id,call.gatewayId,call.createdAt,charge.currency,charge.amountMinor,charge.billableSeconds])).digest("hex");
}
export function readVerifiedCarrierCharge(owner:string,call:LiveCall) {
  const charge=readCarrierCharge(call.carrierCharge);
  const key=process.env.TAALPOST_LIVE_RECORD_KEY || process.env.TAALPOST_TELEPHONY_TOKEN;
  const saved=call.carrierChargeProof;
  if (!charge || !key || !call.gatewayId || typeof saved!=="string" || !/^[0-9a-f]{64}$/.test(saved)) return;
  if (timingSafeEqual(Buffer.from(saved,"hex"),Buffer.from(chargeProof(key,owner,call,charge),"hex"))) return charge;
}
function receiptProof(owner:string,id:string,gatewayId:string,legacy=false) {
  // Workspace owners can edit their Supabase JSON directly. Bind receipts to authenticated
  // tenant and call IDs while allowing the same gateway database to be moved to another host.
  const key=process.env.TAALPOST_LIVE_RECORD_KEY || process.env.TAALPOST_TELEPHONY_TOKEN!;
  const scope=legacy ? gatewayUrl().href : "live-call-receipt-v2";
  const digest=createHmac("sha256",key).update(JSON.stringify([scope,owner,id,gatewayId])).digest("hex");
  return legacy ? digest : "v2:"+digest;
}
function verifiedReceipt(owner:string,call:LiveCall) {
  const {gatewayId,gatewayProof}=call;
  if (!gatewayId || !jobIdPattern.test(gatewayId) || !gatewayProof || !/^(?:v2:)?[0-9a-f]{64}$/.test(gatewayProof)) {
    throw new ApiError("This carrier receipt could not be verified.",409);
  }
  const nextProof=receiptProof(owner,call.id,gatewayId);
  const proof=gatewayProof.startsWith("v2:") ? nextProof : receiptProof(owner,call.id,gatewayId,true);
  if (!timingSafeEqual(Buffer.from(gatewayProof),Buffer.from(proof))) {
    throw new ApiError("This carrier receipt could not be verified.",409);
  }
  const url=gatewayUrl();
  url.pathname=url.pathname.replace(/\/$/,"")+"/"+encodeURIComponent(gatewayId);
  return {gatewayId,proof,nextProof,url};
}
function validateDestination(state:Workspace,owner:string,phone:string) {
  if (!readRecipients(owner,state).includes(phone)) throw new ApiError("Choose an approved test number or add one before calling.",403);
  ensureContactAllowsCalls(state,phone);
}
export async function submitLiveCall(user:LiveOperator, input:Record<string,unknown>, update:WorkspaceChange, send:typeof fetch=fetch,
  campaign?:{id:string;name:string;brief:string}) {
  requireOperator(user);
  if (input.confirmed!==true) throw new ApiError("Confirm that you want to place a real phone call.");
  const id=readId(input.id);
  const retry=input.action==="retry";
  const attempt=randomUUID();
  const phone=retry ? undefined : phoneNumber(input.phone);
  const name=retry ? undefined : field(input.name,"Contact name",100);
  const agentId=retry ? undefined : field(input.agentId,"Voice agent",100);
  const callerId=retry || input.callerId===undefined ? undefined : phoneNumber(input.callerId);
  const convoLink=!retry && input.convoWins===true && input.whatsapp===true
    ? campaign ? await requireConvoWins(user.id,input.website)
      : await requireCallLink({owner:user.id,agentId:agentId!,phone:phone!},input.website)
    : undefined;
  const whatsapp=input.whatsapp===true;
  const visits=input.visits===true;
  const reserved=await update(state=>{
    const jobs=state.liveCalls ??= [];
    const existing=jobs.find(c=>c.id.toLowerCase()===id);
    if (existing) {
      if (existing.campaignId!==campaign?.id) throw new ApiError("Manage this call from its campaign.",409);
      if (!retry && (existing.phone!==phone || existing.agentId!==agentId || existing.name!==name || existing.callerId!==callerId ||
        existing.followup?.convoLink!==convoLink || !!existing.followup?.whatsapp!==whatsapp || !!existing.followup?.visits!==visits)) throw new ApiError("This request ID belongs to a different call.",409);
      if (existing.gatewayId || terminal(existing.status)) return false;
      if (existing.followup && existing.followup.expires<=Date.now()) throw new ApiError("The follow-up authorization expired. Check the carrier record before starting a new call.",409);
      validateDestination(state,user.id,existing.phone);
      if (!retry || existing.dispatchLeaseUntil>Date.now()) return false;
      if (!state.agents.some(a=>a.id===existing.agentId)) throw new ApiError("Restore the agent before retrying this call.",409);
      existing.status="submitting";
      existing.dispatchLeaseUntil=Date.now()+20000;
      existing.dispatchAttempt=attempt;
      return;
    }
    if (retry) throw new ApiError("Live call not found.",404);
    const lead=state.callbackLeads?.find(row=>row.id===id);
    if (lead && (lead.phone!==phone || lead.name!==name || lead.agentId!==agentId)) {
      throw new ApiError("This request ID belongs to a different callback.",409);
    }
    validateDestination(state,user.id,phone!);
    const agent=state.agents.find(a=>a.id===agentId);
    if (!agent) throw new ApiError("Voice agent not found.",404);
    if (jobs.some(c=>c.phone===phone && !terminal(c.status))) throw new ApiError("A live request already exists for this number. Open it in Conversations.",409);
    const property=agent.property===undefined ? undefined : readPropertyProject(agent.property);
    if (property===null) throw new ApiError("Update the agent's project details before calling.");
    const shop=agent.useShopFacts ? readShopFacts(state.shop) : undefined;
    const product=agent.product===undefined ? undefined : readProductFacts(agent.product);
    if (product===null || (product && (shop || property))) throw new ApiError("Check this agent's approved product answers before calling.");
    if (shop===null || (shop && property)) throw new ApiError("Check this agent's approved business details before calling.");
    if (!campaign && product && typeof input.whatsapp!=="boolean" &&
        needsPilotChoice({owner:user.id,agentId:agent.id,phone:phone!},jobs)) {
      throw new ApiError("Choose WhatsApp or voice only for this test in the live call dialog.",409);
    }
    if (product && whatsapp && !convoLink) throw new ApiError("Connect ConvoWins and approve this product’s website before enabling WhatsApp.",409);
    if (whatsapp && process.env.CALLWINS_DISABLE_WHATSAPP==="true") throw new ApiError("WhatsApp follow-ups are paused.",409);
    if ((whatsapp || visits) && (!process.env.TAALPOST_CALL_ACTIONS_URL || !["English","Hindi","Telugu"].includes(agent.language) ||
       (whatsapp && !convoLink && !whatsAppEnabled(user.id)) || (visits && !property))) throw new ApiError("Set up the selected follow-ups before starting the call.",409);
    jobs.unshift({id,agentId:agent.id,agentName:agent.name,language:agent.language,brief:campaign?.brief ?? agent.brief,name:name!,phone:phone!,callerId,property,shop,
      ...(product ? {product} : {}),...(isRoomTone(agent.roomTone) && agent.roomTone ? {roomTone:agent.roomTone} : {}),
      ...(campaign ? {campaignId:campaign.id,campaignName:campaign.name} : {}),
      ...((whatsapp || visits) ? {followup:{whatsapp,visits,...(convoLink ? {convoLink}:{}),expires:Date.now()+18*60_000}} : {}),
      createdAt:new Date().toISOString(),status:"submitting",duration:0,transcript:[],dispatchLeaseUntil:Date.now()+20000,dispatchAttempt:attempt});
  });
  const call=findCall(reserved,id);
  if (call.dispatchAttempt!==attempt || call.gatewayId) return call;
  let receiptId:string;
  try {
    const grant:ActionGrant|undefined=call.followup && {...call.followup,owner:user.id,call:call.id,phone:call.phone,agentId:call.agentId,project:call.property ? JSON.stringify([call.property.name,call.property.location]) : null};
    const followup=grant && {token:signAction("call-action",grant),whatsapp:grant.whatsapp,visits:grant.visits};
    const hosted=gatewayUrl().href===process.env.TAALPOST_GATEWAY_PUBLIC_URL?.replace(/\/$/,"")+"/api/voice/jobs";
    const resultToken=hosted && requestIdPattern.test(user.id)
      ? signAction("hosted-result",{owner:user.id,id:call.id,phone:call.phone,agentId:call.agentId,campaignId:campaign?.id}) : undefined;
    const result=await queueCarrierCall({requestId:gatewayKey(user.id,call.id),resultToken,agentId:call.agentId,language:call.language,brief:call.brief,contactName:call.name,phone:call.phone,callerId:call.callerId,property:call.property,shop:call.shop,product:call.product,roomTone:call.roomTone,followup},send);
    if (!jobIdPattern.test(result.id)) throw new ApiError("The carrier returned an invalid job ID.",502);
    receiptId=result.id;
  } catch (error) {
    const declined = error instanceof ApiError && (error.status===422 || error.status===429);
    const state=await update(current=>{
      const row=findCall(current,id);
      if (row.gatewayId || row.dispatchAttempt!==attempt) return false;
      row.status=declined ? "failed" : "unconfirmed";
      if (declined) row.summary=error.message;
      row.dispatchLeaseUntil=0;
    });
    return findCall(state,id);
  }
  const proof=receiptProof(user.id,call.id,receiptId);
  const state=await update(current=>{
    const row=findCall(current,id);
    if (row.gatewayId) return false;
    row.gatewayId=receiptId;row.gatewayProof=proof;row.status="queued";row.dispatchLeaseUntil=0;
  });
  return findCall(state,id);
}

function parseReport(input:unknown,expected:string) {
  const r=record(input);
  if (r.id!==expected || !carrierStatuses.includes(r.status as CarrierStatus) || typeof r.duration!=="number" || !Number.isFinite(r.duration) || r.duration<0 || !Array.isArray(r.transcript) || r.transcript.length>2000) throw new ApiError("The carrier returned an invalid status report.",502);
  const transcript=r.transcript.map(raw=>{
    const line=record(raw);
    if ((line.speaker!=="Agent" && line.speaker!=="Contact") || typeof line.text!=="string" || line.text.length>12000) throw new ApiError("The carrier returned an invalid transcript.",502);
    return {speaker:line.speaker as "Agent"|"Contact",text:line.text};
  });
  const status=r.status as CarrierStatus;
  return {status, duration:conversationDuration(status,Math.round(r.duration)), transcript, summary:typeof r.summary==="string" ? r.summary.slice(0,12000) : undefined,
    carrierCharge:readCarrierCharge(r.carrierCharge)};
}

function isReviewable(call:LiveCall) {
  return call.status==="completed" && Array.isArray(call.transcript) &&
    call.transcript.some(turn=>turn?.speaker==="Contact" && typeof turn.text==="string" && turn.text.trim());
}

function mergeReport(owner:string,row:LiveCall,report:ReturnType<typeof parseReport>,previousDuration:number) {
  if (row.status!==report.status && (terminal(row.status) || carrierStatuses.indexOf(row.status as CarrierStatus)>carrierStatuses.indexOf(report.status))) return false;
  if (!terminal(row.status) || row.duration===previousDuration) {
    row.duration=terminal(report.status) ? report.duration : Math.max(row.duration,report.duration);
  }
  row.status=report.status;
  if (report.carrierCharge && terminal(report.status)) {
    const key=process.env.TAALPOST_LIVE_RECORD_KEY || process.env.TAALPOST_TELEPHONY_TOKEN!;
    row.carrierCharge=report.carrierCharge;
    row.carrierChargeProof=chargeProof(key,owner,row,report.carrierCharge);
  }
  if (report.transcript.length>=row.transcript.length) row.transcript=report.transcript;
  if (report.summary!==undefined) row.summary=report.summary;
  return true;
}

// Only a binding created by the app for this job may select the destination
// workspace. Carrier callback fields must never supply a workspace or call ID.
export function hostedResultTarget(token:unknown,key:string,phone:string,agentId:string) {
  const value=readAction("hosted-result",token);
  if (!value) return;
  const {owner,id,phone:to,agentId:agent,campaignId}=record(value);
  if (typeof owner!=="string" || !requestIdPattern.test(owner) || typeof id!=="string" || !requestIdPattern.test(id) ||
    to!==phone || agent!==agentId || gatewayKey(owner,id)!==key) return;
  if (campaignId!==undefined && (typeof campaignId!=="string" || !requestIdPattern.test(campaignId))) return;
  return {owner,id,phone,agentId,...(campaignId ? {campaignId} : {})};
}

export function saveHostedResult(state:Workspace,target:NonNullable<ReturnType<typeof hostedResultTarget>>,gatewayId:string,input:unknown,review?:LiveCall["review"]) {
  const {owner,id,phone,agentId}=target;
  const row=findCall(state,id);
  const report=parseReport(input,gatewayId);
  if (row.phone!==phone || row.agentId!==agentId || row.campaignId!==target.campaignId) return false;
  if (!terminal(report.status) && !target.campaignId) return false;
  if (row.gatewayId) {
    if (row.gatewayId!==gatewayId) return false;
    verifiedReceipt(owner,row);
  } else if (row.status!=="unconfirmed" && row.status!=="submitting") return false;
  // A callback can arrive before the POST response or after a lost receipt.
  row.gatewayId=gatewayId;
  row.gatewayProof=receiptProof(owner,id,gatewayId);
  row.dispatchLeaseUntil=0;
  if (!mergeReport(owner,row,report,row.duration)) return false;
  if (review?.property && row.property && isReviewable(row) && !row.review?.property) {
    row.review=review;
    recordPropertyFollowUp(state,row);
  }
}

export async function refreshLiveCall(user:LiveOperator, input:Record<string,unknown>, read:()=>Promise<Workspace>, update:WorkspaceChange, send:typeof fetch=fetch) {
  requireOperator(user);
  const id=readId(input.id);
  const saved=findCall(await read(),id);
  if (!saved.gatewayId) return saved;
  const {url,gatewayId,proof,nextProof}=verifiedReceipt(user.id,saved);
  let response:Response;
  try { response=await send(url,{method:"GET",headers:{Authorization:"Bearer "+process.env.TAALPOST_TELEPHONY_TOKEN},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)}); }
  catch {throw new ApiError("Carrier status is temporarily unavailable.",503);}
  if (!response.ok) throw new ApiError("Carrier status is temporarily unavailable.",502);
  let report:ReturnType<typeof parseReport>;
  try { report=parseReport(await response.json(),gatewayId); }
  catch { throw new ApiError("The carrier returned an invalid status report.",502); }
  const state=await update(current=>{
    const row=findCall(current,id);
    if (row.gatewayId!==gatewayId || (row.gatewayProof!==proof && row.gatewayProof!==nextProof)) throw new ApiError("The carrier receipt has changed.",409);
    const proofChanged=row.gatewayProof!==nextProof;
    row.gatewayProof=nextProof;
    if (!mergeReport(user.id,row,report,saved.duration) && !proofChanged) return false;
  });
  const current=findCall(state,id);
  if (current.property && !current.review?.property && !isReviewable(saved) && isReviewable(current)) {
    // Save carrier status before asking for notes so an unavailable review never hides the transcript.
    try {return await reviewLiveCall(user,{id},read,update,send);}
    catch (error) {
      if (!(error instanceof ApiError)) throw error;
    }
  }
  return current;
}

export async function reviewLiveCall(user:LiveOperator, input:Record<string,unknown>, read:()=>Promise<Workspace>, update:WorkspaceChange, send:typeof fetch=fetch) {
  requireOperator(user);
  const id=readId(input.id);
  const saved=findCall(await read(),id);
  if (!isReviewable(saved)) {
    throw new ApiError("A completed call with a caller transcript is needed before AI review.",409);
  }
  const {url,gatewayId,proof,nextProof}=verifiedReceipt(user.id,saved);
  let review=readCallReview(saved.review);
  if (saved.property && !review?.property) review=null;
  if (review && proof===nextProof) return saved;
  if (!review) {
    url.pathname+="/review";
    let response:Response;
    try {
      response=await send(url,{method:"POST",headers:{Authorization:"Bearer "+process.env.TAALPOST_TELEPHONY_TOKEN},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(25000)});
    } catch {
      throw new ApiError("AI call review is temporarily unavailable. Try again in a moment.",503);
    }
    if (!response.ok) throw new ApiError("AI call review is temporarily unavailable. Try again in a moment.",503);
    const result=await response.json().catch(()=>null) as {review?:unknown} | null;
    review=readCallReview(result?.review);
    if (!review || (saved.property && !review.property)) throw new ApiError("The gateway returned an invalid call review.",502);
  }
  const verifiedReview=review;
  const state=await update(current=>{
    const row=findCall(current,id);
    if (row.gatewayId!==gatewayId || (row.gatewayProof!==proof && row.gatewayProof!==nextProof) || row.status!=="completed") {
      throw new ApiError("The call record changed. Refresh it and try again.",409);
    }
    let existing=readCallReview(row.review);
    if (row.property && !existing?.property) existing=null;
    if (existing && row.gatewayProof===nextProof) return false;
    row.gatewayProof=nextProof;
    row.review=existing ?? verifiedReview;
    recordPropertyFollowUp(current,row);
  });
  return findCall(state,id);
}
