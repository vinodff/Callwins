import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { NextRequest } from "next/server";
import { POST } from "../app/api/live/actions/route";
import { intakePropertyEnquiry, mutate } from "../lib/domain";
import { localRegister, localUpdate, localWorkspace } from "../lib/local";
import { signAction } from "../lib-live/action-tokens";

test("the calling endpoint signs the offered visit for the call and safely handles two confirmations",async()=>{
  Object.assign(process.env,{
    SUPABASE_URL:"",SUPABASE_PUBLISHABLE_KEY:"",SUPABASE_ANON_KEY:"",SUPABASE_SECRET_KEY:"",
    SUPABASE_SERVICE_ROLE_KEY:"",SUPABASE_SECRET_KEYS:"",
    TAALPOST_DB_PATH:join(mkdtempSync(join(tmpdir(),"callswins-visit-route-")),"workspace.sqlite"),
    TAALPOST_TELEPHONY_TOKEN:"test-fixture-authorization-for-visit-actions",
  });
  const owner=(await localRegister("visits@example.test","Test owner","test-password")).user.id;
  const property={name:"Lakeview Homes",location:"Miyapur",priceGuide:"",details:"",visitNotes:""};
  const id=randomUUID(), phone="+919876540001", expires=Date.now()+60_000;
  const state=localUpdate(owner,current=>{
    mutate(current,{type:"agent.save",name:"Visits",language:"Telugu",voice:"Mira",brief:"Ask when the buyer would like to visit.",property});
    const agentId=current.agents[0].id;
    mutate(current,{type:"visit.slot.add",agentId,startsAt:new Date(Date.now()+96_000_000).toISOString()});
    intakePropertyEnquiry(current,agentId,{name:"Buyer",phone,permissionToCall:true},"one");
    current.liveCalls=[{id,agentId,language:"Telugu",agentName:"Visits",name:"Buyer",phone,property,brief:"Ask about a site visit.",
      followup:{whatsapp:false,visits:true,expires},status:"connected",createdAt:new Date().toISOString(),duration:0,transcript:[],dispatchAttempt:"fixture",dispatchLeaseUntil:0}];
  });
  const agentId=state.agents[0].id;
  const grant={owner,call:id,phone,agentId,project:JSON.stringify([property.name,property.location]),expires,whatsapp:false,visits:true};
  const token=signAction("call-action",grant);
  const send=(action:string,slotId?:string,authorization=process.env.TAALPOST_TELEPHONY_TOKEN, proof=token)=>POST(new NextRequest("http://localhost/api/live/actions",{
    method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+authorization},body:JSON.stringify({action,token:proof,slotId}),
  }));
  assert.equal((await send("visit.options",undefined,"invalid")).status,401);
  assert.equal((await send("visit.options",undefined,undefined,signAction("call-action",{...grant,phone:"+919876540002"}))).status,403);
  const offer=await (await send("visit.options")).json();
  assert.equal(offer.status,"options");
  assert.equal(offer.slots.length,1);
  assert.equal((await send("visit.confirm","unverified")).status,409);
  const [a,b]=await Promise.all([send("visit.confirm",offer.slots[0].id),send("visit.confirm",offer.slots[0].id)]);
  assert.deepEqual([(await a.json()).status,(await b.json()).status].sort(),["already-booked","booked"]);
  assert.equal(localWorkspace(owner).propertyFollowUps?.[0].visitAt,offer.slots[0].startsAt);
});
