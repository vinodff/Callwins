import { failed, json } from "../../../../../lib/http";
import { remoteAdminRequest } from "../../../../../lib/remote";
import { tickCampaigns } from "../../../../../lib-live/campaign-worker";
import { uuid } from "../../../../../lib-live/gateway-protocol";

export const runtime="nodejs";
export const maxDuration=60;

export async function POST(request:Request) {
  try {
    const header=request.headers.get("authorization") ?? "";
    const ticket=header.slice(7);
    if (!header.startsWith("Bearer ") || !uuid.test(ticket) || process.env.CALLWINS_HOSTED_VOICE!=="true") return json({error:"Unauthorized."},401);
    const claim=await remoteAdminRequest("/rest/v1/rpc/callwins_claim_tick","POST",{ticket});
    if (!claim.ok) return json({error:"Scheduler unavailable."},503);
    if (await claim.json()!==true) return json({error:"Expired or invalid tick."},401);
    await tickCampaigns();
    return json({ok:true});
  } catch (error) { return failed(error); }
}
