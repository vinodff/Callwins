import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { NextRequest } from "next/server";
import { GET, POST } from "../app/api/live/campaigns/route";
import { POST as trigger } from "../app/api/live/campaigns/tick/route";
import { emptyWorkspace, mutate } from "../lib/domain";
import { campaignStats, nextCallingTime } from "../lib/live-campaign";
import { authorizeCampaignDial, prepareCampaign, type CampaignRow } from "../lib-live/campaigns";
import { finishAttempt, processCampaign } from "../lib-live/campaign-worker";
import { readVerifiedCarrierCharge } from "../lib-live/workspace";

const owner=randomUUID(),agentId=randomUUID();
const actor={id:owner,email:"campaign@example.test",name:"Campaign QA",email_confirmed_at:new Date().toISOString()};
const a="+919999999999",b="+918888888888",c="+917777777777",line="+916666666666";
const origin="https://example.test";
Object.assign(process.env,{
  CALLWINS_HOSTED_VOICE:"true",TAALPOST_ENABLE_LIVE_CALLS:"true",TAALPOST_GATEWAY_PUBLIC_URL:origin,
  TAALPOST_TELEPHONY_URL:origin+"/api/voice/jobs",TAALPOST_TELEPHONY_TOKEN:randomUUID(),
  TAALPOST_LIVE_RECORD_KEY:randomUUID(),TAALPOST_LIVE_OPERATOR_EMAILS:actor.email,
  TAALPOST_LIVE_TEST_NUMBERS:[a,b,c].join(","),SUPABASE_URL:"https://db.example.test",
  SUPABASE_PUBLISHABLE_KEY:"fixture",SUPABASE_SECRET_KEY:"sb_secret_fixture",
});
const input={name:"Callbacks",agentId,callerId:line,startHour:0,endHour:24,channels:1,
  contacts:[{name:"First",phone:a,variables:{city:"Pune"}},{name:"Duplicate",phone:"9999999999"},
    {name:"Second",phone:b},{name:"Third",phone:c},{name:"Excluded",phone:"+915555555555"}]};
function fixture() {
  const state=emptyWorkspace(actor);
  mutate(state,{type:"agent.save",name:"Test",language:"Hindi",voice:"Warm",brief:"Speak to {name} in {city}."});
  state.agents[0].id=agentId;
  return state;
}

test("campaign WhatsApp is opt-in, product scoped, and limited to a verified HTTPS website",()=>{
  const state=fixture();
  assert.equal(prepareCampaign(owner,state,input).followupWebsite,undefined);
  const draft={...input,followupWebsite:"https://demo.example.test/"};
  assert.throws(()=>prepareCampaign(owner,state,draft),/product agent/);
  state.agents[0].product={name:"Practice",language:"Hindi",answers:{overview:"Interview practice."}};
  assert.throws(()=>prepareCampaign(owner,state,{...draft,followupWebsite:"http://example.test"}),/HTTPS/);
  assert.equal(prepareCampaign(owner,state,draft).followupWebsite,draft.followupWebsite);
});
test("draft checks approved recipients, deduplication, do-not-call, channel count and maximum attempts",()=>{
  const state=fixture();
  state.contacts.push({name:"Third",phone:c,dnd:true,createdAt:new Date().toISOString(),id:randomUUID()});
  const data=prepareCampaign(owner,state,{...input,retryDelays:[30,120]});
  assert.equal(data.maxAttempts,6);
  assert.equal(data.duplicates,1);
  assert.equal(data.recipients.length,4);
  assert.equal(data.recipients[2].excluded,"Do not call");
  assert.equal(data.recipients[3].excluded,"Number not approved");
  assert.throws(()=>prepareCampaign(owner,state,{...input,channels:3}),/one live channel/);
  assert.throws(()=>prepareCampaign(owner,state,{...input,contacts:[input.contacts[4]]}),/No approved/);
  assert.throws(()=>prepareCampaign(owner,state,{...input,retryDelays:[5]}),/retry delays/);
  assert.equal(state.calls.length+state.campaigns.length,0);
});

test("an unanswered retry observes closing hour, weekends, holidays, early starts and the retry cap",()=>{
  const friday=Date.parse("2026-12-25T17:40:00+05:30");
  const data=prepareCampaign(owner,fixture(),{...input,contacts:[input.contacts[0]],days:[1,2,3,4,5],
    holidays:["2026-12-28"],startHour:9,endHour:18,retryDelays:[30]},friday);
  const row:CampaignRow={owner,id:randomUUID(),revision:1,created:new Date(friday).toISOString(),next_run:null,status:"running",data};
  const first={id:randomUUID(),status:"no-answer" as const,started:friday,duration:0};
  data.active=0;
  data.recipients[0].attempts.push(first);
  finishAttempt(row,first,friday);
  const tuesday=Date.parse("2026-12-29T09:00:00+05:30");
  assert.equal(Date.parse(row.next_run!),tuesday);
  assert.equal(nextCallingTime({...data,startAt:tuesday+60000},friday),tuesday+60000);
  assert.equal(campaignStats(row).retrying,1);
  data.active=0;
  delete data.recipients[0].due;
  const second={...first,id:randomUUID(),started:tuesday};
  data.recipients[0].attempts.push(second);
  finishAttempt(row,second,tuesday);
  assert.equal(row.status,"completed");
  assert.equal(row.next_run,null);
  assert.equal(campaignStats(row).retrying,0);
});

test("API to scheduled worker to carrier receipts processes one contact at a time and survives competing ticks",async t=>{
  let state=fixture(),revision=0;
  let row:CampaignRow|undefined;
  const tickets=new Set<string>();
  const requests:{phone:string;brief:string}[]=[];
  const jobs=new Map<string,Record<string,unknown>>();
  t.mock.method(globalThis,"fetch",async (url:string|URL,opts:RequestInit)=>{
    const {pathname,hostname,searchParams}=new URL(url);
    const json=Response.json;
    const content=opts.body ? JSON.parse(String(opts.body)) : {};
    const eq=(key:string)=>searchParams.get(key)?.slice(3);
    if (hostname==="example.test") {
      if (pathname.endsWith("/caller-ids")) return json({callerIds:[line],defaultCallerId:line});
      assert.equal(pathname,"/api/voice/jobs");
      const headers=new Headers(opts.headers);
      const key=headers.get("idempotency-key")!;
      assert.ok(!jobs.has(key));
      const id=randomUUID();
      requests.push(content);
      jobs.set(key,{id,request_key:key,carrier:randomUUID(),status:"queued",duration:0,transcript:"[]",
        input:JSON.stringify({...content,resultToken:headers.get("x-callwins-result")})});
      return json({id},{status:202});
    }
    assert.equal(hostname,"db.example.test");
    if (pathname.startsWith("/auth/")) return json(actor);
    if (pathname.endsWith("/callwins_claim_tick")) return json(tickets.delete(content.ticket));
    if (pathname.endsWith("/workspaces")) {
      assert.equal(eq("owner"),owner);
      if (opts.method==="GET") return json([{data:state,revision}]);
      if (Number(eq("revision"))!==revision) return json([]);
      state=content.data;
      return json([{revision:++revision}]);
    }
    if (pathname.endsWith("/callwins_voice_jobs")) {
      if (eq("request_key")) {
        const job=jobs.get(eq("request_key")!);
        return json(job ? [job] : []);
      }
      return json(searchParams.has("created") ? [] : [...jobs.values()].filter(job=>job.status==="queued"));
    }
    assert.ok(pathname.endsWith("/callwins_campaigns"));
    if (opts.method==="POST") {
      row={...content,id:randomUUID(),status:"draft",created:new Date().toISOString(),revision:0,next_run:null};
      return json([row]);
    }
    if (opts.method==="PATCH") {
      assert.equal(eq("owner"),owner);
      if (row!.revision!==Number(eq("revision"))) return json([]);
      row={...row,...content};
      return json([row]);
    }
    if (eq("owner") && eq("owner")!==owner) return json([]);
    return json(row ? [row] : []);
  });
  const endpoint=origin+"/api/live/campaigns";
  const headers={"Content-Type":"application/json",cookie:"taalpost_access=test"};
  const post=(data:object)=>POST(new NextRequest(endpoint,{method:"POST",headers,body:JSON.stringify(data)}));
  const command=(action:string)=>post({action,id:row!.id,revision:row!.revision,confirmed:true,maxAttempts:row!.data.maxAttempts});
  const tick=(ticket=randomUUID())=>trigger(new Request(endpoint+"/tick",{method:"POST",headers:{authorization:"Bearer "+ticket}}));
  const run=async()=>{const token=randomUUID();tickets.add(token);assert.equal((await tick(token)).status,200);assert.equal((await tick(token)).status,401);};
  assert.equal((await GET(new NextRequest(endpoint))).status,401);
  assert.equal((await tick()).status,401);
  assert.equal((await post({action:"create",...input})).status,201);
  assert.equal(requests.length,0);
  assert.equal((await post({action:"start",id:row!.id,revision:0})).status,400);
  assert.equal((await command("start")).status,200);
  state.contacts.push({name:"Third",phone:c,dnd:true,createdAt:new Date().toISOString(),id:randomUUID()});
  await Promise.all([run(),run()]);
  assert.equal(requests.length,1);
  assert.equal(requests[0].brief,"Speak to First in Pune.");
  const firstId=state.liveCalls![0].id;
  assert.equal(state.liveCalls![0].campaignId,row!.id);
  await authorizeCampaignDial(owner,row!.id,firstId,a,agentId,line);
  const job=[...jobs.values()][0];
  Object.assign(job,{status:"connected",connected:Date.now()-25_000,transcript:JSON.stringify([{speaker:"Contact",text:"Hello"}])});
  await run();
  assert.equal(state.liveCalls![0].status,"connected");
  assert.equal(state.liveCalls![0].transcript.length,1);
  assert.equal(campaignStats(row!).connected,1);
  assert.ok(campaignStats(row!).seconds>=25);
  assert.equal((await command("pause")).status,200);
  await assert.rejects(authorizeCampaignDial(owner,row!.id,firstId,a,agentId,line),/no longer/);
  Object.assign(job,{status:"completed",duration:43,transcript:JSON.stringify([{speaker:"Contact",text:"Hello"}]),
    charge:{currency:"INR",amountMinor:44,billableSeconds:43}});
  await run();
  assert.equal(row!.status,"paused");
  assert.equal(row!.next_run,null);
  assert.equal(readVerifiedCarrierCharge(owner,state.liveCalls![0])?.amountMinor,44);
  assert.equal(state.liveCalls![0].transcript[0].text,"Hello");
  assert.equal((await command("start")).status,200);
  await run();
  assert.deepEqual(requests.map(r=>r.phone),[a,b]);
  Object.assign([...jobs.values()][1],{status:"no-answer"});
  await run();
  await run();
  assert.equal(row!.status,"completed");
  assert.equal(row!.next_run,null);
  assert.equal(campaignStats(row!).skipped,2);
  assert.equal(campaignStats(row!).connected,1);
  assert.equal(campaignStats(row!).attempts,2);
  assert.equal(state.calls.length,0);
  // A carrier receipt can arrive after the scheduler has marked the list complete.
  delete row!.data.recipients[0].attempts[0].charge;
  const list=await (await GET(new NextRequest(endpoint,{headers}))).json();
  assert.equal(list.campaigns[0].owner,undefined);
  assert.equal(list.campaigns[0].data.recipients[0].variables,undefined);
  assert.equal(list.campaigns[0].data.recipients[0].attempts[0].charge.amountMinor,44);
  state.liveCalls!.find(call=>call.id===firstId)!.carrierCharge!.amountMinor=500;
  const changed=await (await GET(new NextRequest(endpoint,{headers}))).json();
  assert.equal(changed.campaigns[0].data.recipients[0].attempts[0].charge,undefined);
  assert.equal((await command("start")).status,409);
  assert.equal((await post({...input,action:"create"})).status,201);
  assert.equal((await command("start")).status,200);
  assert.equal((await command("cancel")).status,200);
  await processCampaign(row!);
  assert.equal(requests.length,2);
});
