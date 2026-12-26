import type { NextRequest } from "next/server";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { ApiError, record } from "../../../../lib/domain";
import { prepareDatabaseFile } from "../../../../lib/database-file";
import { body, failed, json } from "../../../../lib/http";
import { localUpdate, localWorkspace } from "../../../../lib/local";
import { productTopics, readProductFacts } from "../../../../lib/product-facts";
import { contactHasOptedOut } from "../../../../lib/property";
import { remoteAdminUpdate, remoteMode } from "../../../../lib/remote";
import type { LiveCall, Workspace } from "../../../../lib/types";
import { readAction, signAction, validActionAuthorization, type ActionGrant } from "../../../../lib-live/action-tokens";
import { listLiveVisitOffers, confirmLiveVisit, type LiveVisitOffer, type LiveVisitResult } from "../../../../lib-live/visit-booking";
import { convoWins, requestedDetails, whatsAppSelection } from "../../../../lib-live/convowins";
import { resolveCallLink } from "../../../../lib-live/pilot-whatsapp";
import { gatewayKey } from "../../../../lib-live/workspace";
import { lookupKnowledge } from "../../../../lib-live/knowledge";
import { knowledgeEnabled } from "../../../../lib-live/knowledge-store";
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
  if (!call || grant.expires<=Date.now() || state.profile.id!==grant.owner || call.phone!==grant.phone || call.agentId!==grant.agentId ||
      grant.project!==project || call.followup?.expires!==grant.expires || call.followup?.visits!==grant.visits ||
      call.followup?.convoLink!==grant.convoLink || call.followup?.whatsapp!==grant.whatsapp || ["completed","failed","busy","no-answer"].includes(call.status) || contactHasOptedOut(state,call.phone)) {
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
    if (data.action==="whatsapp.send") {
      const selection=whatsAppSelection(data);
      if (process.env.CALLWINS_DISABLE_WHATSAPP==="true" || !grant.whatsapp || !selection) return json({status:"blocked"});
      if (grant.convoLink) {
        const {language,topics}=selection;
        let priceWithheld=false;
        if (req.signal.aborted) return json({status:"blocked"});
        const {owner,link}=await resolveCallLink(grant,grant.convoLink,call.campaignId);
        // Keep delegated receipts distinct from the sender's own call IDs.
        const receipt=owner===grant.owner ? grant.call : gatewayKey(grant.owner,grant.call);
        const result=await convoWins(owner,async()=>{
          const latest=await read(grant.owner);
          allowedCall(latest,grant);
          let details="";
          if (call.product) {
            const product=readProductFacts(latest.agents.find(agent=>agent.id===call.agentId)?.product);
            if (!product || product.name!==call.product.name || product.language!==call.product.language)
              throw new ApiError("The product has changed.",409);
            // Make the approval snapshot the final asynchronous read before
            // signing. Cancellation and grant expiry are checked again below.
            const knowledge=await lookupKnowledge(grant.owner,grant.agentId,product,topics.map(topic=>productTopics[topic]).join(" "));
            if (!knowledgeEnabled()) knowledge.unavailable=true;
            ({details,priceWithheld}=requestedDetails(knowledge,topics,language));
          }
          if (grant.expires<=Date.now() || !whatsAppSelection(data)) throw new ApiError("Confirmation expired.",403);
          return {link,call:receipt,phone:grant.phone,language,consent:true,
            ...(details ? {action:"sendDetails",details} : {action:"send"})};
        },req.signal);
        return json({status:result.status ?? "unavailable",...(priceWithheld ? {priceWithheld:true} : {})});
      }
      // A fixed legacy template cannot guarantee a reviewed product price.
      if (call.product || !whatsAppEnabled(grant.owner)) return json({status:"unavailable"});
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
