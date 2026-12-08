import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyWorkspace, intakePropertyEnquiry, mutate } from "../lib/domain";
import { recordPropertyFollowUp } from "../lib/property";
import type { LiveCall, PropertyProject } from "../lib/types";

const property:PropertyProject={name:"Lakeview Homes",location:"Miyapur",priceGuide:"₹80 lakh to ₹95 lakh",details:"Two-bedroom homes.",visitNotes:"Meet at the sales office."};

function fixture() {
  const state=emptyWorkspace({id:"owner",name:"Property team",email:"owner@example.test"});
  mutate(state,{type:"agent.save",name:"Visits",language:"Telugu",voice:"Mira",brief:"Qualify property enquiries and ask when they can visit.",property});
  return {state,agent:state.agents[0]};
}

test("property enquiries require permission and retries never create calls or duplicate work",()=>{
  const {state,agent}=fixture();
  const lead={name:"First buyer",phone:"9876543210",permissionToCall:true,source:"Website form",budget:"₹90 lakh"};
  assert.throws(()=>intakePropertyEnquiry(state,agent.id,{...lead,permissionToCall:false},"first"),/agree to a callback/);
  assert.throws(()=>intakePropertyEnquiry(state,agent.id,lead,undefined),/Idempotency-Key/);
  const first=intakePropertyEnquiry(state,agent.id,lead,"first");
  assert.equal(first.created,true);
  assert.deepEqual(intakePropertyEnquiry(state,agent.id,lead,"first"),{id:first.id,created:false});
  assert.throws(()=>intakePropertyEnquiry(state,agent.id,{...lead,budget:"₹95 lakh"},"first"),/different enquiry data/);
  assert.equal(intakePropertyEnquiry(state,agent.id,lead,"new-submission").id,first.id);
  assert.equal(state.calls.length,0);
  assert.equal(state.liveCalls?.length ?? 0,0);
  assert.equal(state.propertyFollowUps?.length,1);
  assert.equal(state.propertyFollowUps?.[0].source,"enquiry");
  assert.equal(state.propertyFollowUps?.[0].details?.budget,"₹90 lakh");
});

test("property practice and real visits reserve independently and cannot double-book within either mode",()=>{
  const {state,agent}=fixture();
  const simulate={type:"call.test",agentId:agent.id,name:"Sample buyer",phone:"+12025550101",direction:"outbound",scenario:"interested"};
  mutate(state,simulate);
  assert.equal(state.calls[0].propertyDetails?.budget,"₹80 lakh");
  assert.match(state.calls[0].transcript[1].text,/ఎనభై లక్షల లోపు/);
  const practice=state.propertyFollowUps![0];
  const propertyLead={name:"Real buyer",phone:"9876543210",permissionToCall:true};
  const actual=intakePropertyEnquiry(state,agent.id,propertyLead,"real-1");
  const other=intakePropertyEnquiry(state,agent.id,{...propertyLead,name:"Another buyer",phone:"9876543211"},"real-2");
  const time=Date.now()+86_400_000;
  const startsAt=new Date(time).toISOString();
  assert.throws(()=>mutate(state,{type:"visit.slot.add",agentId:agent.id,startsAt:"2028-02-30T13:00:00.000Z"}),/future visit time/);
  mutate(state,{type:"visit.slot.add",agentId:agent.id,startsAt});
  assert.throws(()=>mutate(state,{type:"visit.slot.add",agentId:agent.id,startsAt:new Date(time+600_000).toISOString()}),/overlaps/);
  const visitSlotId=state.propertyVisitSlots![0].id;
  const book={type:"followup.update",status:"booked",visitSlotId};
  mutate(state,{...book,id:practice.id});
  mutate(state,{...book,id:actual.id});
  assert.throws(()=>mutate(state,{...book,id:other.id}),/no longer available/);
  assert.throws(()=>mutate(state,{type:"visit.slot.remove",id:visitSlotId}),/Move or close/);
  assert.throws(()=>mutate(state,{type:"followup.update",id:actual.id,status:"attended"}),/after its scheduled time/);
  mutate(state,{type:"followup.update",id:practice.id,status:"attended"});
  mutate(state,{type:"followup.update",id:actual.id,status:"closed"});
  mutate(state,{...book,id:other.id});
  assert.equal(practice.status,"attended");
  assert.equal(state.propertyFollowUps?.find(row=>row.id===other.id)?.visitAt,startsAt);
});

test("recorded opt-outs close pending property work and block a fresh enquiry",()=>{
  const {state,agent}=fixture();
  const lead={name:"Buyer",phone:"9876543210",permissionToCall:true};
  const saved=intakePropertyEnquiry(state,agent.id,lead,"consented");
  const call:LiveCall={id:"connected-property",agentId:agent.id,agentName:agent.name,language:agent.language,brief:agent.brief,
    name:lead.name,phone:"+919876543210",createdAt:new Date().toISOString(),status:"completed",property,duration:20,
    transcript:[{speaker:"Contact",text:"Please stop calling me."}],dispatchAttempt:"sent",dispatchLeaseUntil:0,
    review:{outcome:"declined",summary:"Caller asked us to stop calling.",nextStep:"",property:{optOut:true}}};
  recordPropertyFollowUp(state,call);
  recordPropertyFollowUp(state,call);
  assert.equal(state.propertyFollowUps?.length,1);
  assert.equal(state.propertyFollowUps?.[0].id,saved.id);
  assert.equal(state.propertyFollowUps?.[0].sourceCallId,call.id);
  assert.equal(state.propertyFollowUps?.[0].status,"closed");
  assert.equal(state.contacts[0].dnd,true);
  assert.throws(()=>intakePropertyEnquiry(state,agent.id,lead,"newer"),/do-not-call list/);
  recordPropertyFollowUp(state,{...call,id:"earlier-call",createdAt:new Date(Date.now()-60_000).toISOString(),review:{outcome:"callback",summary:"Asked for a callback.",nextStep:"Call tomorrow."}});
  assert.equal(state.propertyFollowUps?.length,1);
  assert.throws(()=>mutate(state,{type:"followup.update",id:saved.id,status:"callback",callbackAt:new Date(Date.now()+60_000).toISOString()}),/caller asked to stop/);
});
