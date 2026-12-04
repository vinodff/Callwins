import type { NextRequest } from "next/server";
import { ApiError } from "../../../lib/domain";
import { body, cookies, failed, json, sameSite, session } from "../../../lib/http";
import { hasLocalPassword, localUpdate, localWorkspace } from "../../../lib/local";
import { remoteMode, remoteUpdate, remoteWorkspace, type UserSession } from "../../../lib/remote";
import type { Workspace } from "../../../lib/types";
import { liveCapabilities, presentLiveCall, refreshLiveCall, submitLiveCall } from "../../../lib-live/workspace";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handle(req:NextRequest) {
  let auth:UserSession | undefined;
  try {
    if (req.method==="POST") sameSite(req);
    auth=await session(req);
    const {user,access}=auth;
    if (!user || !access) throw new ApiError("Sign in to access live calls.",401);
    const hosted=remoteMode();
    const localIds=(process.env.TAALPOST_LIVE_LOCAL_OPERATOR_IDS || "").split(",").map(id=>id.trim());
    const actor={...user,trustedIdentity:hosted ? auth.verifiedEmail===true : localIds.includes(user.id) && hasLocalPassword(user.id)};
    const read=async()=>hosted ? (await remoteWorkspace(user,access)).data : localWorkspace(user.id);
    const update=async(transform:(state:Workspace)=>void|false)=>hosted ? remoteUpdate(user.id,access,transform,user) : localUpdate(user.id,transform);
    if (req.method==="GET") {
      const capabilities=liveCapabilities(actor);
      if (req.nextUrl.searchParams.get("capabilities")==="1") return cookies(json(capabilities),req,auth);
      const calls=(await read()).liveCalls || [];
      return cookies(json({...capabilities,calls:calls.map(presentLiveCall)}),req,auth);
    }
    const input=await body(req);
    if (input.action!=="refresh" && input.action!=="queue" && input.action!=="retry") throw new ApiError("Unknown live call operation.");
    const result=input.action==="refresh" ? await refreshLiveCall(actor,input,read,update) : await submitLiveCall(actor,input,update);
    return cookies(json({call:presentLiveCall(result)},input.action==="refresh" ? 200 : 202),req,auth);
  } catch(err) {
    const response=failed(err);
    return auth?.refresh ? cookies(response,req,auth) : response;
  }
}
export const GET=handle;
export const POST=handle;
