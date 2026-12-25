import type { NextRequest } from "next/server";
import { ApiError } from "../../../../lib/domain";
import { body, json } from "../../../../lib/http";
import { changeRecipients, fixedTestOperator, readRecipients } from "../../../../lib-live/recipients";
import { withLiveWorkspace } from "../../../../lib-live/request";
import { canManageLiveRecipients } from "../../../../lib-live/workspace";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(req:NextRequest) {
  return withLiveWorkspace(req,async ({actor,read})=>{
    const canManage = canManageLiveRecipients(actor);
    const numbers = canManage ? readRecipients(actor.id,await read()) : [];
    return json({numbers,canManage:canManage && !fixedTestOperator(actor.id)});
  });
}

export function POST(req:NextRequest) {
  return withLiveWorkspace(req,async ({actor,update})=>{
    if (!canManageLiveRecipients(actor)) throw new ApiError("This account cannot manage live test numbers.",403);
    return json(await changeRecipients(actor.id,await body(req),update));
  });
}
