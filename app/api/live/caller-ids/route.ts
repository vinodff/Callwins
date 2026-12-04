import type { NextRequest } from "next/server";
import { ApiError } from "../../../../lib/domain";
import { json } from "../../../../lib/http";
import { listCarrierCallerIds } from "../../../../lib/telephony-gateway";
import { withLiveWorkspace } from "../../../../lib-live/request";
import { canManageLiveRecipients } from "../../../../lib-live/workspace";

export const runtime="nodejs";

export function GET(req:NextRequest) {
  return withLiveWorkspace(req,async ({actor})=>{
    if (!canManageLiveRecipients(actor)) throw new ApiError("Caller IDs are available to approved live operators.",403);
    return json(await listCarrierCallerIds());
  });
}
