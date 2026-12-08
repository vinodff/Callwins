import { ApiError } from "../lib/domain";
import { contactHasOptedOut, isAvailablePropertyVisitSlot } from "../lib/property";
import type { LiveCall, PropertyFollowUp, Workspace } from "../lib/types";

export interface LiveVisitOffer {
  slotId:string;
  startsAt:string;
  followUpId:string;
  existingSlotId:string|null;
}

export type LiveVisitResult = {status:"booked"|"rescheduled"|"already-booked";startsAt:string};

type VisitCall = Pick<LiveCall,"agentId"|"phone"|"property">;
const invalidVisit=()=>new ApiError("This visit request is no longer available for this caller.",409);
const maxOffers=5;

function liveVisitFollowUp(state:Workspace,call:VisitCall):PropertyFollowUp|undefined {
  const current=state.agents.find(agent=>agent.id===call.agentId)?.property;
  if (!current || !call.property || current.name!==call.property.name || current.location!==call.property.location ||
      contactHasOptedOut(state,call.phone)) return;

  const matches=(state.propertyFollowUps ?? []).filter(row=>row.source!=="practice" && row.agentId===call.agentId &&
    row.phone===call.phone && row.projectName===current.name && row.projectLocation===current.location);
  if (matches.some(row=>row.details?.optOut)) return;

  const booked=matches.filter(row=>row.status==="booked");
  if (booked.length) return booked.length===1 && booked[0].visitSlotId ? booked[0] : undefined;
  const pending=matches.filter(row=>row.status==="open" || row.status==="callback");
  return pending.length===1 ? pending[0] : undefined;
}

export function listLiveVisitOffers(state:Workspace,call:VisitCall,now=Date.now()):LiveVisitOffer[] {
  const followUp=liveVisitFollowUp(state,call);
  if (!followUp) return [];
  const existingSlotId=followUp.visitSlotId ?? null;
  return (state.propertyVisitSlots ?? [])
    .filter(slot=>slot.id!==existingSlotId && isAvailablePropertyVisitSlot(state,followUp,slot,now))
    .sort((a,b)=>Date.parse(a.startsAt)-Date.parse(b.startsAt) || a.id.localeCompare(b.id))
    .slice(0,maxOffers)
    .map(slot=>({slotId:slot.id,startsAt:slot.startsAt,followUpId:followUp.id,existingSlotId}));
}

// The caller must provide a server-issued offer for this authenticated call.
// Run this inside the workspace updater to recheck availability on every retry.
export function confirmLiveVisit(state:Workspace,call:VisitCall,offer:LiveVisitOffer,now=Date.now()):LiveVisitResult {
  const followUp=liveVisitFollowUp(state,call);
  if (!followUp || followUp.id!==offer.followUpId) throw invalidVisit();
  const slot=(state.propertyVisitSlots ?? []).find(row=>row.id===offer.slotId);
  if (!slot || slot.startsAt!==offer.startsAt || !isAvailablePropertyVisitSlot(state,followUp,slot,now)) {
    throw new ApiError("That visit time is no longer available.",409);
  }
  if (followUp.status==="booked" && followUp.visitSlotId===slot.id && followUp.visitAt===slot.startsAt) {
    return {status:"already-booked",startsAt:slot.startsAt};
  }
  if ((followUp.visitSlotId ?? null)!==offer.existingSlotId) throw invalidVisit();

  followUp.visitSlotId=slot.id;
  followUp.visitAt=slot.startsAt;
  followUp.status="booked";
  followUp.updatedAt=new Date(now).toISOString();
  delete followUp.callbackAt;
  return {status:offer.existingSlotId ? "rescheduled" : "booked",startsAt:slot.startsAt};
}
