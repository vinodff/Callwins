import type { NextRequest } from "next/server";
import { ApiError } from "../../../lib/domain";
import { body, json } from "../../../lib/http";
import { withLiveWorkspace } from "../../../lib-live/request";
import { canManageLiveRecipients, liveCapabilities, presentLiveCall, refreshLiveCall, reviewLiveCall, submitLiveCall } from "../../../lib-live/workspace";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(req:NextRequest) {
  return withLiveWorkspace(req,async ({actor,read})=>{
    const capabilitiesOnly=req.nextUrl.searchParams.get("capabilities")==="1";
    const state=!capabilitiesOnly || canManageLiveRecipients(actor) ? await read() : undefined;
    const capabilities=liveCapabilities(actor,state);
    return json(capabilitiesOnly ? capabilities : {...capabilities,calls:(state?.liveCalls ?? []).map(call=>presentLiveCall(call,actor.id))});
  });
}

export function POST(req:NextRequest) {
  return withLiveWorkspace(req,async ({actor,read,update})=>{
    const input=await body(req);
    if (input.action==="refresh") return json({call:presentLiveCall(await refreshLiveCall(actor,input,read,update),actor.id)});
    if (input.action==="review") return json({call:presentLiveCall(await reviewLiveCall(actor,input,read,update),actor.id)});
    if (input.action==="queue" || input.action==="retry") return json({call:presentLiveCall(await submitLiveCall(actor,input,update),actor.id)},202);
    throw new ApiError("Unknown live call operation.");
  });
}
