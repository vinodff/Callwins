import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { ApiError, field, phoneNumber, record } from "../lib/domain";
import { queueCarrierCall } from "../lib/telephony-gateway";
import { carrierStatuses, type CarrierStatus, type LiveCall, type LiveCallView, type Profile, type Workspace } from "../lib/types";

type Change = (transform:(workspace: Workspace) => void | false) => Promise<Workspace>;
export type LiveOperator = Profile & {trustedIdentity:boolean};
const csvValues = (value?:string) => (value || "").split(",").map(s => s.trim()).filter(Boolean);
const terminal = (status:LiveCall["status"]) => ["completed","failed","busy","no-answer"].includes(status);
const jobIdPattern = /^[a-zA-Z0-9_-]{1,128}$/;
const requestIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function gatewayUrl() {
  let url:URL;
  try { url = new URL(process.env.TAALPOST_TELEPHONY_URL || ""); }
  catch { throw new ApiError("The live telephony gateway URL is missing or invalid.",503); }
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) throw new ApiError("Configure a credential-free HTTPS gateway URL.",503);
  if ((process.env.TAALPOST_TELEPHONY_TOKEN || "").length<32) throw new ApiError("Configure a telephony gateway token of at least 32 characters.",503);
  return url;
}
export function liveCapabilities(user:LiveOperator) {
  const email=user.email.trim().toLowerCase();
  if (!user.trustedIdentity || !email || email.endsWith("@demo.invalid") || !csvValues(process.env.TAALPOST_LIVE_OPERATOR_EMAILS).some(e=>e.toLowerCase()===email)) return {enabled:false,numbers:[] as string[]};
  if (process.env.TAALPOST_ENABLE_LIVE_CALLS !== "true") return {enabled:false,numbers:[] as string[]};
  try {
    gatewayUrl();
    const numbers=[...new Set(csvValues(process.env.TAALPOST_LIVE_TEST_NUMBERS).map(phoneNumber))];
    if (numbers.some(number=>!/^\+91\d{10}$/.test(number))) return {enabled:false,numbers:[] as string[]};
    return {enabled:numbers.length>0,numbers};
  } catch { return {enabled:false,numbers:[] as string[]}; }
}
function requireOperator(user:LiveOperator) {
  const access=liveCapabilities(user);
  if (!access.enabled) throw new ApiError("Live calling is unavailable for this account.",403);
  return access;
}
function findCall(state:Workspace,id:string) {
  const call=state.liveCalls?.find(c=>c.id===id);
  if (!call) throw new ApiError("Live call not found.",404);
  return call;
}
function readId(value:unknown) {
  if (typeof value!=="string" || !requestIdPattern.test(value)) throw new ApiError("Supply a valid call request ID.");
  return value;
}
function gatewayKey(owner:string, id:string) {
  const digest=createHash("sha256").update(JSON.stringify([owner,id])).digest();
  digest[6]=(digest[6] & 15) | 64;
  digest[8]=(digest[8] & 63) | 128;
  const hex=digest.subarray(0,16).toString("hex");
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join("-");
}
export function presentLiveCall(c:LiveCall):LiveCallView {
  const {id,agentId,agentName,language,name,phone,createdAt,status,duration,transcript,summary}=c;
  return {id,agentId,agentName,language,name,phone,createdAt,status,duration,transcript,summary,hasReceipt:!!c.gatewayId,retryAt:c.dispatchLeaseUntil};
}
function receiptProof(owner:string,id:string,gatewayId:string) {
  // The caller can edit its own workspace via the Supabase public API. A receipt from one
  // tenant must never authorize a lookup against the global carrier credential for another.
  const key=process.env.TAALPOST_LIVE_RECORD_KEY || process.env.TAALPOST_TELEPHONY_TOKEN!;
  return createHmac("sha256",key).update(JSON.stringify([gatewayUrl().href,owner,id,gatewayId])).digest("hex");
}
function validateDestination(state:Workspace,phone:string,allowed:string[]) {
  if (!allowed.includes(phone)) throw new ApiError("Choose a test number approved by the operator.",403);
  if (state.contacts.some(c=>c.phone===phone && c.dnd)) throw new ApiError("This contact is on your do-not-call list.",409);
}
export async function submitLiveCall(user:LiveOperator, input:Record<string,unknown>, update:Change, send:typeof fetch=fetch) {
  const access=requireOperator(user);
  if (input.confirmed!==true) throw new ApiError("Confirm that you want to place a real phone call.");
  const id=readId(input.id);
  const retry=input.action==="retry";
  const attempt=randomUUID();
  const phone=retry ? undefined : phoneNumber(input.phone);
  const name=retry ? undefined : field(input.name,"Contact name",100);
  const agentId=retry ? undefined : field(input.agentId,"Voice agent",100);
  const reserved=await update(state=>{
    const jobs=state.liveCalls ??= [];
    const existing=jobs.find(c=>c.id===id);
    if (existing) {
      if (!retry && (existing.phone!==phone || existing.agentId!==agentId || existing.name!==name)) throw new ApiError("This request ID belongs to a different call.",409);
      if (existing.gatewayId) return false;
      validateDestination(state,existing.phone,access.numbers);
      if (!retry || existing.dispatchLeaseUntil>Date.now()) return false;
      if (!state.agents.some(a=>a.id===existing.agentId)) throw new ApiError("Restore the agent before retrying this call.",409);
      existing.status="submitting";
      existing.dispatchLeaseUntil=Date.now()+20000;
      existing.dispatchAttempt=attempt;
      return;
    }
    if (retry) throw new ApiError("Live call not found.",404);
    validateDestination(state,phone!,access.numbers);
    const agent=state.agents.find(a=>a.id===agentId);
    if (!agent) throw new ApiError("Voice agent not found.",404);
    if (jobs.some(c=>c.phone===phone && !terminal(c.status))) throw new ApiError("A live request already exists for this number. Open it in Conversations.",409);
    jobs.unshift({id,agentId:agent.id,agentName:agent.name,language:agent.language,brief:agent.brief,name:name!,phone:phone!,
      createdAt:new Date().toISOString(),status:"submitting",duration:0,transcript:[],dispatchLeaseUntil:Date.now()+20000,dispatchAttempt:attempt});
  });
  const call=findCall(reserved,id);
  if (call.dispatchAttempt!==attempt || call.gatewayId) return call;
  let receiptId:string;
  try {
    const result=await queueCarrierCall({requestId:gatewayKey(user.id,id),agentId:call.agentId,language:call.language,brief:call.brief,contactName:call.name,phone:call.phone},send);
    if (!jobIdPattern.test(result.id)) throw new ApiError("The carrier returned an invalid job ID.",502);
    receiptId=result.id;
  } catch {
    const state=await update(current=>{
      const row=findCall(current,id);
      if (row.gatewayId || row.dispatchAttempt!==attempt) return false;
      row.status="unconfirmed"; row.dispatchLeaseUntil=0;
    });
    return findCall(state,id);
  }
  const proof=receiptProof(user.id,id,receiptId);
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
  return {status:r.status as CarrierStatus, duration:Math.round(r.duration), transcript, summary:typeof r.summary==="string" ? r.summary.slice(0,12000) : undefined};
}
export async function refreshLiveCall(user:LiveOperator, input:Record<string,unknown>, read:()=>Promise<Workspace>, update:Change, send:typeof fetch=fetch) {
  requireOperator(user);
  const id=readId(input.id);
  const saved=findCall(await read(),id);
  if (!saved.gatewayId) return saved;
  const proof=receiptProof(user.id,id,saved.gatewayId);
  if (!jobIdPattern.test(saved.gatewayId) || !saved.gatewayProof || !/^[0-9a-f]{64}$/.test(saved.gatewayProof) || !timingSafeEqual(Buffer.from(saved.gatewayProof,"hex"),Buffer.from(proof,"hex"))) throw new ApiError("This carrier receipt could not be verified.",409);
  const url=gatewayUrl();url.pathname=url.pathname.replace(/\/$/,"")+"/"+encodeURIComponent(saved.gatewayId);
  let response:Response;
  try { response=await send(url,{method:"GET",headers:{Authorization:"Bearer "+process.env.TAALPOST_TELEPHONY_TOKEN},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)}); }
  catch {throw new ApiError("Carrier status is temporarily unavailable.",503);}
  if (!response.ok) throw new ApiError("Carrier status is temporarily unavailable.",502);
  const report=parseReport(await response.json(),saved.gatewayId);
  const state=await update(current=>{
    const row=findCall(current,id);
    if (row.gatewayId!==saved.gatewayId || row.gatewayProof!==proof) throw new ApiError("The carrier receipt has changed.",409);
    if (row.status!==report.status && (terminal(row.status) || carrierStatuses.indexOf(row.status as CarrierStatus)>carrierStatuses.indexOf(report.status))) return false;
    row.status=report.status;
    row.duration=Math.max(row.duration,report.duration);
    if (report.transcript.length>=row.transcript.length) row.transcript=report.transcript;
    if (report.summary!==undefined) row.summary=report.summary;
  });
  return findCall(state,id);
}
