import type { NextRequest } from "next/server";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { ApiError, record } from "../../../../lib/domain";
import { prepareDatabaseFile } from "../../../../lib/database-file";
import { body, failed, json } from "../../../../lib/http";
import { localUpdate, localWorkspace } from "../../../../lib/local";
import { contactHasOptedOut } from "../../../../lib/property";
import { remoteAdminUpdate, remoteMode } from "../../../../lib/remote";
import type { LiveCall, Workspace } from "../../../../lib/types";
import { readAction, signAction, validActionAuthorization, type ActionGrant } from "../../../../lib-live/action-tokens";
import { listLiveVisitOffers, confirmLiveVisit, type LiveVisitOffer, type LiveVisitResult } from "../../../../lib-live/visit-booking";
import { createWhatsAppDelivery, whatsAppEnabled } from "../../../../lib-live/whatsapp";

export const runtime="nodejs";
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
let whatsapp:ReturnType<typeof createWhatsAppDelivery>|undefined;

function delivery() {
  if (!whatsapp) {
    const path=resolve(/* turbopackIgnore: true */ process.env.CALLSWINS_WHATSAPP_DB || ".taalpost/whatsapp.sqlite");
    prepareDatabaseFile(path);
    const db=new DatabaseSync(path);
    db.exec("PRAGMA journal_mode=WAL; PRAGMA busy_timeout=4000;");
    whatsapp=createWhatsAppDelivery(db);
  }
  return whatsapp;
}

function readGrant(value:unknown) {
  const raw=readAction("call-action",value);
  if (!raw) throw new ApiError("This call authorization is unavailable.",403);
  const grant=raw as ActionGrant;
  if (!uuid.test(grant.owner) || !uuid.test(grant.call) || !Number.isFinite(grant.expires) || grant.expires<=Date.now()) {
    throw new ApiError("This call authorization has expired.",403);
  }
  return grant;
}

function allowedCall(state:Workspace,grant:ActionGrant):LiveCall {
  const call=state.liveCalls?.find(row=>row.id===grant.call);
  const project=call?.property ? JSON.stringify([call.property.name,call.property.location]) : null;
  if (!call || state.profile.id!==grant.owner || call.phone!==grant.phone || call.agentId!==grant.agentId ||
      grant.project!==project || call.followup?.expires!==grant.expires || call.followup?.visits!==grant.visits ||
      call.followup?.whatsapp!==grant.whatsapp || ["completed","failed","busy","no-answer"].includes(call.status) || contactHasOptedOut(state,call.phone)) {
    throw new ApiError("This call cannot perform that follow-up.",403);
  }
  return call;
}

async function edit(owner:string,apply:(state:Workspace)=>void|false) {
  return remoteMode() ? remoteAdminUpdate(owner,apply) : localUpdate(owner,apply);
}

async function read(owner:string) {
  return remoteMode() ? edit(owner,()=>false) : localWorkspace(owner);
}

export async function POST(req:NextRequest) {
  try {
    if (!validActionAuthorization(req.headers.get("authorization"))) throw new ApiError("Invalid calling service authorization.",401);
    const data=await body(req);
    const grant=readGrant(data.token);
    const state=await read(grant.owner);
    const call=allowedCall(state,grant);
    if (data.action==="whatsapp.send" && grant.whatsapp && whatsAppEnabled(grant.owner)) {
      const result=await delivery().deliver({ownerId:grant.owner,callId:grant.call,phone:grant.phone,consent:true},async()=>{
        allowedCall(await read(grant.owner),grant);
        return whatsAppEnabled(grant.owner);
      });
      return json({status:result.status});
    }
    if (!grant.visits || !call.property) return json({status:"unavailable"});
    if (data.action==="visit.options" || data.action==="visit.change.options") {
      const changing=data.action==="visit.change.options";
      const slots=listLiveVisitOffers(state,call).filter(offer=>!!offer.existingSlotId===changing)
        .map(offer=>({id:signAction("visit-offer",{call:grant.call,owner:grant.owner,expires:grant.expires,offer}),startsAt:offer.startsAt}));
      return json({status:"options",slots});
    }
    if (data.action==="visit.confirm" || data.action==="visit.change.confirm") {
      const signed=readAction("visit-offer",data.slotId);
      const picked=signed ? record(signed) : null;
      if (!picked || picked.call!==grant.call || picked.owner!==grant.owner || picked.expires!==grant.expires || !picked.offer) {
        throw new ApiError("The offered time is no longer available.",409);
      }
      const offer=picked.offer as LiveVisitOffer;
      if (!!offer.existingSlotId!==(data.action==="visit.change.confirm")) throw new ApiError("Ask the customer to confirm the time again.",409);
      let result:LiveVisitResult|undefined;
      await edit(grant.owner,current=>{
        result=confirmLiveVisit(current,allowedCall(current,grant),offer);
        if (result.status==="already-booked") return false;
      });
      return json(result ?? {status:"unknown"});
    }
    return json({status:"unavailable"});
  } catch (error) {return failed(error);}
}
