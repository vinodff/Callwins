import type { NextRequest } from "next/server";
import { ApiError } from "../../../../lib/domain";
import { body, json } from "../../../../lib/http";
import { changeHandoff, handoffView } from "../../../../lib-live/handoff-workspace";
import { withLiveWorkspace } from "../../../../lib-live/request";
import { canManageLiveRecipients } from "../../../../lib-live/workspace";

export const runtime="nodejs";
export const dynamic="force-dynamic";

function handoff(req:NextRequest) {
  return withLiveWorkspace(req,async ({actor,read,update})=>{
    if (!canManageLiveRecipients(actor)) throw new ApiError("Live agent settings unavailable.",403);
    const agentId=req.nextUrl.searchParams.get("agentId") ?? "";
    if (req.method==="GET") return json(handoffView(await read(),actor.id,agentId));
    const command=await body(req);
    const state=await update(workspace=>changeHandoff(workspace,actor.id,agentId,command));
    return json(handoffView(state,actor.id,agentId));
  });
}
export {handoff as GET,handoff as POST};
