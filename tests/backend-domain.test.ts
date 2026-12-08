import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { test } from "node:test";
import { parseRows } from "../components/workspace/csv";
import { emptyWorkspace, intake, mutate, phoneNumber, seedDemo } from "../lib/domain";
import { queueCarrierCall } from "../lib/telephony-gateway";
import { languages } from "../lib/types";

function sample() {
  const state = emptyWorkspace({id:"test",name:"Tester",email:"test@example.invalid"});
  seedDemo(state);
  return state;
}
test("phone input canonicalizes Indian and international numbers", () => {
  assert.equal(phoneNumber("(98765) 43210"),"+919876543210");
  assert.equal(phoneNumber("91 98765 43210"),"+919876543210");
  assert.equal(phoneNumber("0 (98765) 43210"),"+919876543210");
  assert.equal(phoneNumber("0091 98765 43210"),"+919876543210");
  assert.equal(phoneNumber("+1 212 555 0100"),"+12125550100");
  for (const value of ["","123","91+124455","12foo34",null,{},true]) assert.throws(()=>phoneNumber(value));
});
test("campaign CSV parsing preserves tab-separated columns and rejects malformed quotes", () => {
  assert.deepEqual(parseRows('\uFEFF\r\n\tname\tphone\t\r\n\t"Asha ""A"" Rao"\t+919876543210\t'), [
    ["","name","phone",""],["",'Asha "A" Rao',"+919876543210",""],
  ]);
  assert.deepEqual(parseRows('name,phone,"local\tarea"\n"Rao, Asha",+919876543210,"New\nTown"'), [
    ["name","phone","local\tarea"],["Rao, Asha","+919876543210","New\nTown"],
  ]);
  assert.throws(()=>parseRows('name,phone\nAsha,98765"43210"'),/line 2/);
  assert.throws(()=>parseRows('name,phone\n"Asha"Rao,+919876543210'),/line 2/);
});
test("agent CRUD, valid languages, settings and profile update", () => {
  const w=sample(), agent=w.agents[0];
  mutate(w,{type:"agent.save",id:agent.id,name:"Mira",language:"Telugu",voice:"neutral",brief:"Arrange a meeting"});
  assert.equal(w.agents.length,1); assert.equal(agent.name,"Mira");
  assert.throws(()=>mutate(w,{...agent,type:"agent.save",language:"invalid"}));
  mutate(w,{type:"profile.save",name:"Call team"}); assert.equal(w.profile.name,"Call team");
  mutate(w,{type:"agent.delete",id:agent.id}); assert.equal(w.agents.length,0);
});
test("all seven languages produce localized simulated dialogue and meaningful no-answer state", () => {
  const w=sample(), agent=w.agents[0], greetings=new Set<string>();
  for (const language of languages) {
    mutate(w,{...agent,type:"agent.save",language});
    mutate(w,{type:"call.test",agentId:agent.id,name:"Sam",phone:"9000000001",direction:"inbound",scenario:"interested"});
    const call=w.calls[0]; assert.equal(call.language,language); assert.equal(call.simulated,true);
    assert.deepEqual(call.transcript.map(line=>line.speaker),["Agent","Contact","Agent"]); greetings.add(call.transcript[0].text);
  }
  assert.equal(greetings.size,7);
  mutate(w,{type:"call.test",agentId:agent.id,name:"Sam",phone:"9000000001",direction:"outbound",scenario:"no-answer"});
  assert.equal(w.calls[0].duration,0); assert.deepEqual(w.calls[0].transcript,[]);
});
test("brief, inbound direction and callback memory affect the simulated conversation", () => {
  const w=sample(), a=w.agents[0];
  mutate(w,{...a,type:"agent.save",language:"English",brief:"Book a visit, send WhatsApp details and transfer the call"});
  const cmd={type:"call.test",agentId:a.id,name:"Alex",phone:"9000000002",direction:"inbound",scenario:"callback"};
  mutate(w,cmd); const first=w.calls[0];
  assert.match(first.transcript[0].text,/Thank you for calling/);
  mutate(w,{...cmd,direction:"outbound",scenario:"interested"}); const next=w.calls[0];
  assert.equal(next.previousCallId,first.id); assert.match(next.transcript[0].text,/asked us to call you back/);
  assert.match(next.transcript[0].text,/appointment/);
  assert.deepEqual(next.actions?.map(a=>a.type),["crm","calendar","whatsapp","transfer"]);
  assert(next.webhook);
  assert.equal(next.webhook.signature,"sha256="+createHmac("sha256",w.leadSecret).update(next.webhook.payload).digest("hex"));
  assert.equal(next.webhook.delivered,false);
});
test("lead intake deduplicates explicit retries and rotates secret", () => {
  const w=sample(), agent=w.agents[0], data={name:"Ira",phone:"9000000003"};
  const call=intake(w,agent.id,data,"batch-42");
  assert.equal(intake(w,agent.id,{...data,phone:"+91 90000 00003"},"batch-42").id,call.id);
  assert.throws(()=>intake(w,agent.id,{...data,name:"Another"},"batch-42"));
  assert.equal(w.calls.length,1); assert.equal(w.contacts.length,1);
  const secret=w.leadSecret; mutate(w,{type:"integration.rotate"}); assert.notEqual(w.leadSecret,secret);
});
test("lead intake can return an existing receipt after its agent is removed", () => {
  const w=sample(), agent=w.agents[0], data={name:"Ira",phone:"9000000003"};
  const call=intake(w,agent.id,data,"batch-42");
  mutate(w,{type:"agent.delete",id:agent.id});
  assert.equal(intake(w,agent.id,data,"batch-42").id,call.id);
  assert.throws(()=>intake(w,agent.id,{...data,name:"Another"},"batch-42"),/different contact data/);
  assert.throws(()=>intake(w,agent.id,data,"new-request"),/Agent was not found/);
  assert.equal(w.calls.length,1);
});
test("a later lead retains custom contact fields when it supplies a source or a different field", () => {
  const w=sample(), agent=w.agents[0], contact={name:"Ira",phone:"9000000003"};
  mutate(w,{...agent,type:"agent.save",brief:"Call about {area} and {project} from {source}."});
  intake(w,agent.id,{...contact,variables:{area:"Kondapur",project:"Lake View"}});
  const call=intake(w,agent.id,{...contact,variables:{source:"Saved contact",project:"West View"}});
  assert.equal(call.brief,"Call about Kondapur and West View from Saved contact.");
  assert.equal(call.leadSource,"Saved contact");
  assert.deepEqual(w.contacts[0].variables,{area:"Kondapur",project:"West View",source:"Saved contact"});
  mutate(w,{type:"campaign.create",agentId:agent.id,name:"Existing contacts",contacts:[{...contact,variables:{project:"East View"}}]});
  const campaign=w.campaigns[0];
  assert.equal(campaign.variables?.[w.contacts[0].id].area,"Kondapur");
  assert.equal(campaign.variables?.[w.contacts[0].id].project,"East View");
});
test("campaigns deduplicate contacts, filter recent and do-not-call, pause, step and retry", () => {
  const w=sample(), agentId=w.agents[0].id;
  const contacts=Array.from({length:12},(_,i)=>({name:"Contact "+i,phone:String(9000000000+i)}));
  mutate(w,{type:"contact.add",...contacts[0]}); mutate(w,{type:"contact.dnd",id:w.contacts[0].id,dnd:true});
  assert.throws(()=>mutate(w,{type:"call.test",agentId,...contacts[0],direction:"outbound"}));
  mutate(w,{type:"call.test",agentId,...contacts[1],direction:"inbound",scenario:"interested"});
  mutate(w,{type:"campaign.create",agentId,name:"Winter list",channels:3,skipRecentDays:5,contacts:[...contacts,...contacts]});
  const c=w.campaigns[0]; assert.equal(c.pending.length,10);
  assert.throws(()=>mutate(w,{type:"agent.delete",id:agentId}));
  mutate(w,{type:"campaign.start",id:c.id}); mutate(w,{type:"campaign.step",id:c.id});
  assert.equal(c.completed,3); mutate(w,{type:"campaign.pause",id:c.id}); mutate(w,{type:"campaign.step",id:c.id});
  assert.equal(c.completed,3); mutate(w,{type:"campaign.edit",id:c.id,channels:2});
  mutate(w,{type:"campaign.start",id:c.id}); while(c.pending.length) mutate(w,{type:"campaign.step",id:c.id});
  assert.equal(c.status,"completed"); assert.equal(c.completed,10);
  const unanswered=w.calls.filter(call=>call.campaignId===c.id && call.outcome==="no-answer").length;
  if (unanswered) {
    mutate(w,{type:"campaign.retry",id:c.id}); assert.equal(c.pending.length,unanswered);
    while(c.pending.length) mutate(w,{type:"campaign.step",id:c.id});
    assert.equal(w.calls.filter(call=>call.campaignId===c.id).length,10+unanswered);
  }
});
test("a saved campaign skips newly contacted leads while allowing explicitly retried calls", () => {
  const w=sample(), agentId=w.agents[0].id;
  const recent={name:"Contacted after import",phone:"9000000099"};
  const retryContact=Array.from({length:300},(_,i)=>({name:"Retry contact",phone:"+919000009"+String(i).padStart(3,"0")}))
    .find(contact=>createHash("sha256").update(contact.phone+agentId+":0").digest()[0]%4===3);
  assert(retryContact);
  mutate(w,{type:"campaign.create",agentId,name:"Saved contacts",channels:2,skipRecentDays:5,contacts:[recent,retryContact]});
  const campaign=w.campaigns[0];
  mutate(w,{type:"call.test",agentId,...recent,direction:"outbound",scenario:"interested"});
  mutate(w,{type:"campaign.start",id:campaign.id});
  mutate(w,{type:"campaign.step",id:campaign.id});
  assert.equal(campaign.status,"completed");
  assert.equal(campaign.completed,2);
  assert.deepEqual(w.calls.filter(call=>call.campaignId===campaign.id).map(call=>call.phone),[retryContact.phone]);
  mutate(w,{type:"campaign.retry",id:campaign.id});
  mutate(w,{type:"campaign.step",id:campaign.id});
  assert.deepEqual(w.calls.filter(call=>call.campaignId===campaign.id).map(call=>call.phone),[retryContact.phone,retryContact.phone]);
});
test("live gateway requires explicit opt-in and yields a queued receipt only", async () => {
  const job={requestId:"sample-001",agentId:"sample-agent",language:"Hindi" as const,brief:"Arrange a visit.",contactName:"Sample",phone:"9000000000"};
  delete process.env.TAALPOST_ENABLE_LIVE_CALLS;
  const unused=async()=>{ throw Error("unexpected network call"); };
  await assert.rejects(queueCarrierCall(job,unused),/disabled/);
  process.env.TAALPOST_ENABLE_LIVE_CALLS="true";process.env.TAALPOST_TELEPHONY_URL="https://example.invalid/calls";process.env.TAALPOST_TELEPHONY_TOKEN="test-token";
  const receipt=await queueCarrierCall(job,async (_,opt)=>{
    const headers=new Headers(opt?.headers); assert.equal(headers.get("Idempotency-Key"),job.requestId);
    assert.equal(JSON.parse(String(opt?.body)).phone,"+919000000000"); return Response.json({id:"q-1"},{status:202});
  });
  assert.deepEqual(receipt,{id:"q-1",status:"queued",simulated:false});
  await assert.rejects(queueCarrierCall(job,async()=>new Response(null,{status:422})),/declined/);
  await assert.rejects(queueCarrierCall(job,unused),/same request ID/);
  delete process.env.TAALPOST_ENABLE_LIVE_CALLS;delete process.env.TAALPOST_TELEPHONY_URL;delete process.env.TAALPOST_TELEPHONY_TOKEN;
});
test("schedules respect calling days and holidays in India; campaign variables stay bound to the import",()=>{
  const w=sample(), a=w.agents[0];
  mutate(w,{...a,type:"agent.save",brief:"Arrange a viewing in {area} with {lead_name}."});
  const india=new Date(Date.now()+19800000), date=india.toISOString().slice(0,10), today=india.getUTCDay();
  const contacts=[{name:"Test Lead",phone:"9000000030",variables:{area:"Pune"}}];
  mutate(w,{type:"campaign.create",name:"City calls",agentId:a.id,contacts,days:[(today+1)%7]});
  const c=w.campaigns[0];
  mutate(w,{type:"campaign.start",id:c.id});mutate(w,{type:"campaign.step",id:c.id});
  assert.equal(c.completed,0);
  mutate(w,{type:"campaign.edit",id:c.id,days:[today],holidays:[date]});mutate(w,{type:"campaign.step",id:c.id});
  assert.equal(c.completed,0);
  assert.throws(()=>mutate(w,{type:"campaign.edit",id:c.id,holidays:["2026-02-30"]}));
  assert.throws(()=>mutate(w,{type:"campaign.edit",id:c.id,days:[]}));
  mutate(w,{type:"campaign.edit",id:c.id,holidays:[]});
  intake(w,a.id,{...contacts[0],variables:{area:"Bengaluru"}});
  mutate(w,{type:"campaign.step",id:c.id});assert.equal(c.completed,1);
  assert.equal(w.calls[0].brief,"Arrange a viewing in Pune with Test Lead.");
  assert.equal(w.calls[1].brief,"Arrange a viewing in Bengaluru with Test Lead.");
});
test("automatic unanswered retries wait until due, pause, resume, honor calling preferences, and terminate",()=>{
  const w=sample(), a=w.agents[0];
  const contacts=Array.from({length:3000},(_,i)=>({name:"Trial "+i,phone:"+91900000"+String(i).padStart(4,"0")}));
  const lead=contacts.find(contact=>[0,1,2].every(attempt=>createHash("sha256").update(contact.phone+a.id+":"+attempt).digest()[0]%4===3));
  assert(lead);
  mutate(w,{type:"campaign.create",agentId:a.id,name:"Scheduled retries",contacts:[lead],retryDelays:[120,30]});
  const c=w.campaigns[0], action=(type:string,fields:Record<string,unknown>={})=>mutate(w,{type:"campaign."+type,id:c.id,...fields});
  action("start");action("step");
  assert.equal(c.status,"running");assert.equal(c.completed,0);assert.equal(w.calls.length,1);assert.equal(c.pending.length,0);
  assert(Math.abs(Date.parse(c.retrySchedule![0].dueAt)-Date.now()-30*60000)<1000);
  action("step");assert.equal(w.calls.length,1);
  action("pause");c.retrySchedule![0].dueAt=new Date(0).toISOString();action("step");assert.equal(w.calls.length,1);
  action("start");action("step");assert.equal(w.calls.length,2);
  assert(Math.abs(Date.parse(c.retrySchedule![0].dueAt)-Date.now()-120*60000)<1000);
  c.retrySchedule![0].dueAt=new Date(0).toISOString();
  action("edit",{holidays:[new Date(Date.now()+19800000).toISOString().slice(0,10)]});
  action("step");assert.equal(w.calls.length,2);
  action("edit",{holidays:[]});action("step");assert.equal(w.calls.length,3);assert.equal(c.status,"completed");assert.equal(c.completed,1);
});
test("campaigns pause at workspace capacity with pending contacts preserved",()=>{
  const w=sample(), agentId=w.agents[0].id;
  const contacts=[{name:"One",phone:"9000000001"},{name:"Two",phone:"9000000002"}];
  mutate(w,{type:"call.test",agentId,...contacts[0],direction:"inbound",scenario:"interested"});
  w.calls=Array(9999).fill(w.calls[0]);
  mutate(w,{type:"campaign.create",name:"Near quota",agentId,channels:3,contacts});
  const c=w.campaigns[0];
  mutate(w,{type:"campaign.start",id:c.id});mutate(w,{type:"campaign.step",id:c.id});mutate(w,{type:"campaign.step",id:c.id});
  assert.equal(w.calls.length,10000);assert.equal(c.pending.length,1);assert.equal(c.status,"paused");assert.match(c.pauseReason || "",/limit/);
});
test("editing retries recalculates queued times and closes a campaign when none remain",()=>{
  const w=sample(), agentId=w.agents[0].id;
  mutate(w,{type:"campaign.create",name:"Reschedule calls",agentId,contacts:[{name:"Ira",phone:"9000000060"}],retryDelays:[30,120]});
  const c=w.campaigns[0], action=(type:string,fields:Record<string,unknown>={})=>mutate(w,{type:"campaign."+type,id:c.id,...fields});
  action("start");
  const attemptAt=Date.now();
  c.retrySchedule=[{contactId:c.pending.shift()!,attempt:1,dueAt:new Date(attemptAt+30*60000).toISOString()}];
  assert.equal(action("step"),false);
  action("edit",{retryDelays:[120]});
  assert.equal(Date.parse(c.retrySchedule[0].dueAt),attemptAt+120*60000);
  action("edit",{retryDelays:[]});
  assert.deepEqual(c.retrySchedule,[]);
  assert.equal(c.status,"completed");
  assert.equal(c.completed,1);
});
