import type { NextRequest } from "next/server";
import { ApiError } from "../../../../lib/domain";
import { body,json } from "../../../../lib/http";
import { remoteMode } from "../../../../lib/remote";
import { withLiveWorkspace } from "../../../../lib-live/request";
import { canManageLiveRecipients } from "../../../../lib-live/workspace";
import { convoWins } from "../../../../lib-live/convowins";
import { pilotStatus } from "../../../../lib-live/pilot-whatsapp";

export const runtime="nodejs";
export async function GET(req:NextRequest) {
  return withLiveWorkspace(req,async ({actor})=>{
    if (!remoteMode() || !canManageLiveRecipients(actor)) throw new ApiError("Live operator access required.",403);
    if (req.method==="GET") {
      const agent=req.nextUrl.searchParams.get("agent");
      if (agent) {
        const pilot=await pilotStatus(actor.id,agent);
        if (pilot) return json(pilot);
      }
      const status=await convoWins(actor.id,{action:"status"});
      if (req.nextUrl.searchParams.get("pilot")==="1") {
        const pilot=await pilotStatus(actor.id);
        return json({...status,pilot});
      }
      return json(status);
    }
    const input=await body(req);
    if (input.action==="connect") return json(await convoWins(actor.id,{action:"connect",
      website:typeof input.website==="string" ? input.website.trim() : undefined}));
    if (input.action==="disconnect" && typeof input.link==="string") return json(await convoWins(actor.id,{action:"disconnect",link:input.link}));
    throw new ApiError("Unknown connection action.");
  });
}
export const POST=GET;
