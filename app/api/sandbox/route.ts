import type { NextRequest } from "next/server";
import { ApiError } from "@/lib/domain";
import { body, cookies, failed, json, sameSite, session } from "@/lib/http";
import { localUpdate, localWorkspace } from "@/lib/local";
import { remoteMode, remoteUpdate, remoteWorkspace } from "@/lib/remote";
import type { UserSession } from "@/lib/remote";
import { getSandbox, updateSandbox } from "@/lib-extra/sandbox";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req:NextRequest) {
  let auth:UserSession|undefined;
  try {
    auth=await session(req);
    if(!auth.user || !auth.access) throw new ApiError("Sign in to open these settings.",401);
    const workspace=remoteMode() ? (await remoteWorkspace(auth.user,auth.access)).data : localWorkspace(auth.user.id);
    return cookies(json(getSandbox(workspace)),req,auth);
  } catch (error) {
    const response=failed(error);
    return auth?.refresh ? cookies(response,req,auth) : response;
  }
}
export async function POST(req:NextRequest) {
  let auth:UserSession|undefined;
  try {
    sameSite(req);
    auth=await session(req);
    if(!auth.user || !auth.access) throw new ApiError("Sign in to change these settings.",401);
    const command=await body(req);
    const workspace=remoteMode() ?
      await remoteUpdate(auth.user.id,auth.access,state=>updateSandbox(state,command),auth.user) :
      localUpdate(auth.user.id,state=>updateSandbox(state,command));
    return cookies(json(getSandbox(workspace)),req,auth);
  } catch(error) {
    const response=failed(error);
    return auth?.refresh ? cookies(response,req,auth) : response;
  }
}
