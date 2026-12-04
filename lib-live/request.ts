import type { NextRequest, NextResponse } from "next/server";
import { ApiError } from "../lib/domain";
import { cookies, failed, sameSite, session } from "../lib/http";
import { hasLocalPassword, localUpdate, localWorkspace } from "../lib/local";
import { remoteMode, remoteUpdate, remoteWorkspace, type UserSession } from "../lib/remote";
import type { Workspace } from "../lib/types";
import type { WorkspaceChange } from "./recipients";
import type { LiveOperator } from "./workspace";

interface LiveWorkspaceRequest {
  actor:LiveOperator;
  read:()=>Promise<Workspace>;
  update:WorkspaceChange;
}

export async function withLiveWorkspace(req:NextRequest, handle:(context:LiveWorkspaceRequest)=>NextResponse | Promise<NextResponse>) {
  let auth:UserSession | undefined;
  try {
    if (req.method!=="GET") sameSite(req);
    auth = await session(req);
    const {user,access} = auth;
    if (!user || !access) throw new ApiError("Sign in to access live calls.",401);
    const hosted = remoteMode();
    const localIds = (process.env.TAALPOST_LIVE_LOCAL_OPERATOR_IDS || "").split(",").map(id=>id.trim());
    const actor = {...user,trustedIdentity:hosted ? auth.verifiedEmail===true : localIds.includes(user.id) && hasLocalPassword(user.id)};
    const read = async()=>hosted ? (await remoteWorkspace(user,access)).data : localWorkspace(user.id);
    const update:WorkspaceChange = async transform=>hosted ? remoteUpdate(user.id,access,transform,user) : localUpdate(user.id,transform);
    return cookies(await handle({actor,read,update}),req,auth);
  } catch (error) {
    const response = failed(error);
    return auth?.refresh ? cookies(response,req,auth) : response;
  }
}
