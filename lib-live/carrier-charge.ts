import type { LiveCarrierCharge } from "../lib/types";

export function readCarrierCharge(value:unknown):LiveCarrierCharge | undefined {
  if (!value || typeof value!=="object" || Array.isArray(value)) return;
  const {amountMinor,currency,billableSeconds}=value as Partial<LiveCarrierCharge>;
  if (typeof amountMinor!=="number" || !Number.isSafeInteger(amountMinor) || amountMinor<0 || amountMinor>100_000_000 ||
      (currency!=="INR" && currency!=="USD") || typeof billableSeconds!=="number" ||
      !Number.isInteger(billableSeconds) || billableSeconds<0 || billableSeconds>86400) return;
  return {amountMinor,currency,billableSeconds};
}

export async function fetchVobizCharge(authId:string,authToken:string,carrierId:string,send:typeof fetch) {
  const url=`https://api.vobiz.ai/api/v1/Account/${encodeURIComponent(authId)}/cdr/${encodeURIComponent(carrierId)}`;
  const result=await send(url,{headers:{"X-Auth-ID":authId,"X-Auth-Token":authToken},redirect:"error",signal:AbortSignal.timeout(3500)});
  if (!result.ok) return;
  const item=(await result.json())?.data as {total_cost?:unknown;billsec?:unknown;currency?:unknown;billing_status?:unknown} | undefined;
  if (!item || item.billing_status!=="completed" || typeof item.total_cost!=="number" || item.total_cost<0) return;
  return readCarrierCharge({amountMinor:Math.round((item.total_cost+Number.EPSILON)*100),currency:item.currency,billableSeconds:item.billsec});
}
