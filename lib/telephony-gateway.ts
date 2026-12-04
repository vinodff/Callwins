import { ApiError, field, phoneNumber } from "./domain";
import type { Language } from "./types";

export interface OutboundJob {
  requestId: string; agentId: string; language: Language; brief: string; contactName: string; phone: string;
}
export interface CarrierReceipt { id: string; status: "queued"; simulated: false }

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
  const requestId = field(job.requestId,"Request ID",128);
  const payload = { phone:phoneNumber(job.phone), contactName:field(job.contactName,"Contact name",100), agentId:field(job.agentId,"Agent ID",100), language:job.language, brief:field(job.brief,"Call brief",4000) };
  let response:Response;
  try {
    response = await send(url,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json","Idempotency-Key":requestId},body:JSON.stringify(payload),redirect:"error",signal:AbortSignal.timeout(10000)});
  } catch { throw new ApiError("Carrier receipt unavailable. Retry using the same request ID.",503); }
  if (!response.ok) throw new ApiError("Carrier declined the queue request.",502);
  const receipt:unknown = await response.json();
  if (!receipt || typeof receipt !== "object" || !("id" in receipt) || typeof receipt.id !== "string" || !receipt.id.trim()) throw new ApiError("Carrier returned an invalid queue receipt.",502);
  return {id:receipt.id,status:"queued",simulated:false};
}
