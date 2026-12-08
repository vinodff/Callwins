import type { NextRequest } from "next/server";
import { json } from "../../../../lib/http";
import { withLiveWorkspace } from "../../../../lib-live/request";
import { checkLiveReadiness } from "../../../../lib-live/readiness";

export const runtime="nodejs";
export const dynamic="force-dynamic";

export function GET(req:NextRequest) {
  return withLiveWorkspace(req,async ({actor,read})=>json(await checkLiveReadiness(actor,read)));
}
