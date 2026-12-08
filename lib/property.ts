import { randomUUID } from "node:crypto";
import type { Call, LiveCall, PropertyFollowUp, PropertyVisitSlot, Workspace } from "./types";

type PropertyResult=Omit<PropertyFollowUp,"id"|"status"|"updatedAt">;

function upsertFollowUp(state:Workspace,result:PropertyResult) {
  const followUps=state.propertyFollowUps ??= [];
  const replay=result.sourceCallId && followUps.find(row=>row.source===result.source && row.sourceCallId===result.sourceCallId);
  if (replay) return replay;
  const matching=followUps.filter(row=>(row.source==="practice")===(result.source==="practice") && row.agentId===result.agentId && row.phone===result.phone &&
    row.projectName===result.projectName && row.projectLocation===result.projectLocation);
  const previous=(result.source==="live" ? matching.find(row=>row.status==="booked") : undefined) ??
    matching.find(row=>row.status==="open" || row.status==="callback");
  if (previous) {
    if (result.source==="enquiry") {
      previous.enquiryAt ??= result.enquiryAt;
      return previous;
    }
    if ((previous.latestCallAt ?? previous.createdAt)>result.createdAt && !result.details?.optOut) return previous;
    previous.updatedAt=new Date().toISOString();
    previous.latestCallAt=result.createdAt;
    previous.source=result.source;
    previous.sourceCallId=result.sourceCallId;
    previous.contactName=result.contactName;
    previous.notes=result.notes;
    previous.outcome=result.outcome;
    previous.details={...previous.details,...result.details};
    if (result.details?.optOut && previous.status!=="booked") {
      previous.status="closed";
      delete previous.callbackAt;
    }
    return previous;
  }
  const entry:PropertyFollowUp={...result,id:randomUUID(),status:result.details?.optOut ? "closed" : "open",updatedAt:new Date().toISOString()};
  followUps.unshift(entry);
  return entry;
}

export function recordPropertyFollowUp(state:Workspace,call:LiveCall) {
  const {property,review}=call;
  if (!property || call.status!=="completed" || !review ||
      (review.outcome!=="interested" && review.outcome!=="callback" && !review.property?.needsHuman && !review.property?.optOut)) return;
  if (contactHasOptedOut(state,call.phone) && !review.property?.optOut) return;
  upsertFollowUp(state,{agentId:call.agentId,projectName:property.name,projectLocation:property.location,contactName:call.name,phone:call.phone,
    source:"live",sourceCallId:call.id,createdAt:call.createdAt,outcome:review.outcome,
    notes:[review.summary,review.nextStep].filter(Boolean).join(" "),details:review.property});
  if (!review.property?.optOut) return;
  const contact=state.contacts.find(row=>row.phone===call.phone);
  if (contact) contact.dnd=true;
  else if (state.contacts.length<5000) state.contacts.unshift({id:randomUUID(),name:call.name,phone:call.phone,createdAt:call.createdAt,dnd:true});
  for (const followUp of state.propertyFollowUps ?? []) {
    if (followUp.source==="practice" || followUp.phone!==call.phone) continue;
    followUp.details={...followUp.details,optOut:true};
    if (followUp.status==="open" || followUp.status==="callback") followUp.status="closed";
    delete followUp.callbackAt;
  }
}

export function recordPracticePropertyFollowUp(state:Workspace,call:Call) {
  if (!call.property || (call.outcome!=="interested" && call.outcome!=="callback")) return;
  upsertFollowUp(state,{agentId:call.agentId,projectName:call.property.name,projectLocation:call.property.location,contactName:call.name,
    phone:call.phone,source:"practice",sourceCallId:call.id,createdAt:call.createdAt,outcome:call.outcome,notes:call.summary,details:call.propertyDetails});
}

export function recordPropertyEnquiry(state:Workspace,result:Omit<PropertyResult,"source"|"sourceCallId"|"outcome">) {
  return upsertFollowUp(state,{...result,enquiryAt:result.createdAt,source:"enquiry",outcome:"unclear"});
}

export function contactHasOptedOut(state:Workspace,phone:string) {
  const contact=state.contacts.find(row=>row.phone===phone);
  if (contact) return contact.dnd;
  return state.propertyFollowUps?.some(row=>row.source!=="practice" && row.phone===phone && row.details?.optOut)===true ||
    state.shopRequests?.some(row=>row.source!=="practice" && row.phone===phone && row.status==="opted-out")===true;
}

export function isAvailablePropertyVisitSlot(state:Workspace,followUp:PropertyFollowUp,slot:PropertyVisitSlot,now=Date.now()) {
  const startsAt=Date.parse(slot.startsAt);
  const sameProject=(!slot.projectName || slot.projectName===followUp.projectName) && (!slot.projectLocation || slot.projectLocation===followUp.projectLocation);
  return slot.agentId===followUp.agentId && sameProject && startsAt>now && new Date(startsAt).toISOString()===slot.startsAt &&
    !(state.propertyFollowUps ?? []).some(row=>row.id!==followUp.id &&
    (row.source==="practice")===(followUp.source==="practice") && row.visitSlotId===slot.id && (row.status==="booked" || row.status==="attended"));
}
