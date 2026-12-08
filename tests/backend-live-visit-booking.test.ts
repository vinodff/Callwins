import assert from "node:assert/strict";
import {test} from "node:test";
import {emptyWorkspace,intakePropertyEnquiry,mutate} from "../lib/domain";
import {recordPropertyFollowUp} from "../lib/property";
import type {LiveCall,PropertyProject} from "../lib/types";
import {confirmLiveVisit,listLiveVisitOffers} from "../lib-live/visit-booking";

const property:PropertyProject={name:"Lakeview Homes",location:"Miyapur",priceGuide:"",details:"",visitNotes:""};

function setup() {
  const now=Date.now();
  const state=emptyWorkspace({id:"owner",name:"Property team",email:"owner@example.test"});
  mutate(state,{type:"agent.save",name:"Visits",language:"Telugu",voice:"Mira",brief:"Ask when the buyer would like to visit.",property});
  const agent=state.agents[0];
  for (const hours of [26,24,25]) {
    mutate(state,{type:"visit.slot.add",agentId:agent.id,startsAt:new Date(now+hours*3_600_000).toISOString()});
  }
  const first={name:"First buyer",phone:"+919876540001",permissionToCall:true};
  const second={name:"Second buyer",phone:"+919876540002",permissionToCall:true};
  const firstLead=intakePropertyEnquiry(state,agent.id,first,"first");
  const secondLead=intakePropertyEnquiry(state,agent.id,second,"second");
  const call={agentId:agent.id,phone:first.phone,property};
  return {state,now,agent,firstLead,secondLead,call,secondCall:{...call,phone:second.phone}};
}

test("a live call books only its matching prospect, safely replays and reschedules an offered time",()=>{
  const {state,now,call,firstLead,secondCall}=setup();
  const [first,second,third]=listLiveVisitOffers(state,call,now);
  assert.ok(first.startsAt<second.startsAt && second.startsAt<third.startsAt);
  assert.equal(first.followUpId,firstLead.id);
  assert.throws(()=>confirmLiveVisit(state,secondCall,first,now),{status:409});
  assert.throws(()=>confirmLiveVisit(state,call,{...first,startsAt:second.startsAt},now),{status:409});
  assert.deepEqual(confirmLiveVisit(state,call,first,now),{status:"booked",startsAt:first.startsAt});
  assert.deepEqual(confirmLiveVisit(state,call,first,now),{status:"already-booked",startsAt:first.startsAt});
  assert.throws(()=>confirmLiveVisit(state,call,second,now),{status:409});

  const change=listLiveVisitOffers(state,call,now).find(row=>row.slotId===second.slotId)!;
  assert.equal(change.existingSlotId,first.slotId);
  assert.deepEqual(confirmLiveVisit(state,call,change,now),{status:"rescheduled",startsAt:second.startsAt});
  assert.deepEqual(confirmLiveVisit(state,call,change,now),{status:"already-booked",startsAt:second.startsAt});
  const row=state.propertyFollowUps?.find(item=>item.id===firstLead.id);
  assert.equal(row?.visitSlotId,second.slotId);
  assert.equal(listLiveVisitOffers(state,secondCall,now).some(row=>row.slotId===first.slotId),true);
  assert.equal(listLiveVisitOffers(state,secondCall,now).some(row=>row.slotId===second.slotId),false);
});

test("booking rechecks competing reservations, opt-outs, and current project",()=>{
  const {state,now,agent,call,secondCall,secondLead}=setup();
  const [first,second]=listLiveVisitOffers(state,call,now);
  mutate(state,{type:"followup.update",status:"booked",id:secondLead.id,visitSlotId:first.slotId});
  assert.throws(()=>confirmLiveVisit(state,call,first,now),{status:409});
  assert.throws(()=>confirmLiveVisit(state,call,second,Date.parse(second.startsAt)),{status:409});
  const [other]=listLiveVisitOffers(state,secondCall,now);
  mutate(state,{type:"contact.dnd",id:state.contacts.find(contact=>contact.phone===secondCall.phone)?.id,dnd:true});
  assert.deepEqual(listLiveVisitOffers(state,secondCall,now),[]);
  assert.throws(()=>confirmLiveVisit(state,secondCall,other,now),{status:409});
  agent.property={...property,name:"A different project"};
  assert.deepEqual(listLiveVisitOffers(state,call,now),[]);
  assert.throws(()=>confirmLiveVisit(state,call,second,now),{status:409});
});

test("a live review updates the booked lead without replacing its reservation",()=>{
  const {state,now,agent,call,firstLead}=setup();
  const [offer]=listLiveVisitOffers(state,call,now);
  confirmLiveVisit(state,call,offer,now);
  const review:LiveCall={...call,id:"live-call",name:"First buyer",agentName:agent.name,language:agent.language,brief:agent.brief,
    createdAt:new Date(now+1000).toISOString(),duration:180,dispatchAttempt:"attempt",dispatchLeaseUntil:0,status:"completed",transcript:[],
    review:{outcome:"interested",summary:"Buyer confirmed a visit.",nextStep:"Show the property."}};
  recordPropertyFollowUp(state,review);
  recordPropertyFollowUp(state,review);
  const row=state.propertyFollowUps?.find(item=>item.id===firstLead.id);
  assert.equal(state.propertyFollowUps?.length,2);
  assert.equal(row?.status,"booked");
  assert.equal(row?.visitSlotId,offer.slotId);
  assert.equal(row?.sourceCallId,review.id);
});
