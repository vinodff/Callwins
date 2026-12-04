import type { NextRequest } from "next/server";
import { json } from "../../../../lib/http";
import { withLiveWorkspace } from "../../../../lib-live/request";
import { parseLiveUsageDays, summarizeLiveUsage } from "../../../../lib-live/usage";
import { readVerifiedCarrierCharge } from "../../../../lib-live/workspace";

export const runtime="nodejs";
export const dynamic="force-dynamic";

export function GET(req:NextRequest) {
  return withLiveWorkspace(req,async ({actor,read})=>{
    const days=parseLiveUsageDays(req.nextUrl.searchParams.get("days"));
    const {liveCalls}=await read();
    return json(summarizeLiveUsage(Array.isArray(liveCalls) ? liveCalls : [],days,call=>readVerifiedCarrierCharge(actor.id,call)));
  });
}
