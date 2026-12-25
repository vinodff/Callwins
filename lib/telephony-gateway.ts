import { ApiError, field, phoneNumber } from "./domain";
import type { Language, PropertyProject, RoomTone, ShopFacts } from "./types";
import type { ProductFacts } from "./product-facts";

export interface OutboundJob {
  requestId: string; agentId: string; language: Language; brief: string; contactName: string; phone: string; callerId?: string;
  resultToken?: string;
  property?: PropertyProject;
  shop?: ShopFacts;
  product?:ProductFacts;
  roomTone?:RoomTone;
  followup?: {token:string;whatsapp:boolean;visits:boolean};
}
export interface CarrierReceipt { id: string; status: "queued"; simulated: false }

export async function listCarrierCallerIds(send:typeof fetch=fetch) {
  const token=process.env.TAALPOST_TELEPHONY_TOKEN;
  let url:URL;
  try { url=new URL(process.env.TAALPOST_TELEPHONY_URL || ""); }
  catch { throw new ApiError("The calling gateway URL is missing or invalid.",503); }
  if (url.protocol!=="https:" || url.username || url.password || url.search || url.hash || !/\/jobs\/?$/.test(url.pathname) || !token) throw new ApiError("Configure the HTTPS calling gateway jobs URL and token.",503);
  url.pathname=url.pathname.replace(/\/jobs\/?$/, "/caller-ids");
  let data:unknown;
  try {
    const response=await send(url,{headers:{Authorization:"Bearer "+token},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
    if (!response.ok) throw new Error();
    data=await response.json();
  } catch {throw new ApiError("Vobiz caller IDs are temporarily unavailable.",503);}
  const {callerIds,defaultCallerId}=(data || {}) as {callerIds?:unknown;defaultCallerId?:unknown};
  if (!Array.isArray(callerIds) || callerIds.some(number=>typeof number!=="string" || !/^\+91\d{8,12}$/.test(number))) throw new ApiError("The gateway returned an invalid caller ID list.",502);
  return {callerIds:callerIds as string[],defaultCallerId:typeof defaultCallerId==="string" && callerIds.includes(defaultCallerId) ? defaultCallerId : undefined};
}

/**
 * Adapter for an operator-provided telephony gateway. The endpoint must deduplicate
 * Idempotency-Key across retries and return a stable JSON { id } after accepting a job.
 * Deliberately separate from the simulator: a queue receipt is not a completed call.
 */
export async function queueCarrierCall(job: OutboundJob, send: typeof fetch = fetch): Promise<CarrierReceipt> {
  if (process.env.TAALPOST_ENABLE_LIVE_CALLS !== "true") throw new ApiError("Live telephony is disabled.",409);
  const endpoint = process.env.TAALPOST_TELEPHONY_URL;
  const token = process.env.TAALPOST_TELEPHONY_TOKEN;
  if (!endpoint || !token) throw new ApiError("The live gateway requires a URL and server token.",503);
  const url = new URL(endpoint);
  if (url.protocol !== "https:" || url.username || url.password) throw new ApiError("Configure an HTTPS telephony gateway.",503);
  if (job.followup || job.property || job.shop) url.pathname=url.pathname.replace(/\/$/,"")+(job.followup ? "/actions" : job.shop ? "/shop" : "/property");
  const requestId = field(job.requestId,"Request ID",128);
  const payload = { phone:phoneNumber(job.phone), contactName:field(job.contactName,"Contact name",100), agentId:field(job.agentId,"Agent ID",100), language:job.language, brief:field(job.brief,"Call brief",4000), ...(job.callerId ? {callerId:phoneNumber(job.callerId)} : {}), property:job.property, shop:job.shop, product:job.product, roomTone:job.roomTone, followup:job.followup };
  let response:Response;
  try {
    const headers:Record<string,string>={Authorization:"Bearer "+token,"Content-Type":"application/json","Idempotency-Key":requestId};
    if (job.resultToken) headers["X-CallWins-Result"]=job.resultToken;
    response = await send(url,{method:"POST",headers,body:JSON.stringify(payload),redirect:"error",signal:AbortSignal.timeout(10000)});
  } catch { throw new ApiError("Carrier receipt unavailable. Retry using the same request ID.",503); }
  if (job.followup && response.status===404) throw new ApiError("The calling gateway does not support WhatsApp or booking actions yet.",422);
  if (job.property && response.status===404) throw new ApiError("Update the live calling gateway before placing property calls.",422);
  if (job.shop && response.status===404) throw new ApiError("Update the calling gateway before placing a call that uses shop facts.",422);
  if ([422,429].includes(response.status) && response.headers.get("content-type")?.startsWith("application/json")) {
    const body=await response.json().catch(()=>null) as {reason?:string} | null;
    if (response.status===422 && body?.reason==="caller_id_unavailable") throw new ApiError("Choose an active Vobiz caller ID and try again.",422);
    if (response.status===422 && body?.reason==="voice_unconfigured") throw new ApiError("Set up a voice for the agent’s language before calling.",422);
    if (response.status===422 && body?.reason==="followup_unconfigured") throw new ApiError("Connect the calling service to the follow-up endpoint before trying again.",422);
    if (response.status===429 && body?.reason==="channels_in_use") throw new ApiError("All call channels are in use. Wait for the current call to finish and try again.",429);
  }
  if (!response.ok) throw new ApiError("Carrier declined the queue request.",502);
  const receipt:unknown = await response.json();
  if (!receipt || typeof receipt !== "object" || !("id" in receipt) || typeof receipt.id !== "string" || !receipt.id.trim()) throw new ApiError("Carrier returned an invalid queue receipt.",502);
  return {id:receipt.id,status:"queued",simulated:false};
}
