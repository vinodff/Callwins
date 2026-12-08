import type { NextRequest } from "next/server";
import { ApiError, mutate, prepareShopContact } from "../../../lib/domain";
import { body, cookies, failed, json, sameSite, session } from "../../../lib/http";
import { localUpdate, localWorkspace } from "../../../lib/local";
import { remoteMode, remoteUpdate, remoteWorkspace, type UserSession } from "../../../lib/remote";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(req:NextRequest) {
  let auth:UserSession | undefined;
  try {
    auth = await session(req);
    if (!auth.user || !auth.access) throw new ApiError("Sign in to open your workspace.",401);
    const workspace = remoteMode() ? (await remoteWorkspace(auth.user,auth.access)).data : localWorkspace(auth.user.id);
    const shopContact=req.nextUrl.searchParams.get("shopContact");
    if (shopContact!==null) return cookies(json(prepareShopContact(workspace,shopContact,req.nextUrl.searchParams.get("channel"))),req,auth);
    return cookies(json({...workspace,liveCalls:undefined,liveRecipients:undefined,propertyIntakeReceipts:undefined}),req,auth);
  } catch (error) {
    const response=failed(error);
    return auth?.refresh ? cookies(response,req,auth) : response;
  }
}
export async function POST(req:NextRequest) {
  let auth: UserSession | undefined;
  try {
    sameSite(req);
    auth = await session(req);
    if (!auth.user || !auth.access) throw new ApiError("Sign in to update your workspace.",401);
    const cmd = await body(req);
    const workspace = remoteMode() ? await remoteUpdate(auth.user.id,auth.access,s=>mutate(s,cmd),auth.user) : localUpdate(auth.user.id,s=>mutate(s,cmd));
    return cookies(json({...workspace,liveCalls:undefined,liveRecipients:undefined,propertyIntakeReceipts:undefined}),req,auth);
  } catch (error) {
    const response = failed(error);
    return auth?.refresh ? cookies(response,req,auth) : response;
  }
}
