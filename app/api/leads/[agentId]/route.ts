import type { NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { ApiError, field, intake } from "../../../../lib/domain";
import { body, failed, json } from "../../../../lib/http";
import { localLeadOwner, localUpdate } from "../../../../lib/local";
import { remoteLead, remoteMode } from "../../../../lib/remote";
import type { Call, Workspace } from "../../../../lib/types";
export const runtime = "nodejs";
export async function POST(req:NextRequest,context:{params:Promise<{agentId:string}>}) {
  try {
    const {agentId} = await context.params;
    const secret = req.headers.get("X-Lead-Secret") || "";
    if (!/^[0-9a-f]{64}$/.test(secret)) throw new ApiError("Invalid intake credentials.",401);
    const data = await body(req);
    const header = req.headers.get("Idempotency-Key");
    const key = header === null ? undefined : field(header,"Idempotency key",150);
    let call:Call | undefined;
    const update = (state:Workspace) => {
      if (!timingSafeEqual(Buffer.from(secret),Buffer.from(state.leadSecret))) throw new ApiError("Invalid intake credentials.",401);
      const existingCount = state.calls.length;
      call = intake(state,agentId,data,key);
      if (state.calls.length === existingCount) return false as const;
    };
    if (remoteMode()) await remoteLead(secret,update);
    else {
      const id = localLeadOwner(secret);
      if (!id) throw new ApiError("Invalid intake credentials.",401);
      localUpdate(id,update);
    }
    if (!call) throw new ApiError("Lead intake did not finish.",503);
    return json({simulated:true,callId:call.id,contactId:call.contactId,outcome:call.outcome},202);
  } catch (error) {return failed(error);}
}
