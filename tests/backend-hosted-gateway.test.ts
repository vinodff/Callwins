import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { hostedGateway } from "../lib-live/hosted-gateway";
import { changeRecipients } from "../lib-live/recipients";
import { emptyWorkspace, mutate } from "../lib/domain";
import { hostedResultTarget, liveCapabilities, readVerifiedCarrierCharge, saveHostedResult, submitLiveCall } from "../lib-live/workspace";
import { callbackSignature } from "../lib-live/gateway-protocol";
import { changeJob, reserveJob } from "../lib-live/hosted-store";
import type { Workspace } from "../lib/types";

const owner=randomUUID();
const token="test".repeat(10);
const origin="https://voice.example.test";
Object.assign(process.env,{
  CALLWINS_HOSTED_VOICE:"true",CALLWINS_FIXED_TEST_OPERATOR_ID:owner,
  TAALPOST_ENABLE_LIVE_CALLS:"true",TAALPOST_TELEPHONY_TOKEN:token,TAALPOST_LIVE_TEST_NUMBERS:"+919999999999",
  TAALPOST_GATEWAY_PUBLIC_URL:origin,TAALPOST_TELEPHONY_URL:origin+"/api/voice/jobs",
  VOBIZ_AUTH_ID:"fixture",VOBIZ_AUTH_TOKEN:"fixture",VOBIZ_FROM_NUMBER:"+919123456789",
  CARTESIA_API_KEY:"fixture",CARTESIA_VOICE_ID:"fixture",SARVAM_API_KEY:"fixture",
  SUPABASE_URL:"https://database.example.test",SUPABASE_SECRET_KEY:"sb_secret_fixture",
});

test("a verified pilot can only select the fixed recipient",async()=>{
  const actor={id:owner,name:"Test",email:"operator@example.test",trustedIdentity:true};
  assert.deepEqual(liveCapabilities(actor).numbers,["+919999999999"]);
  assert.equal(liveCapabilities(actor).fixedRecipient,true);
  assert.equal(liveCapabilities({...actor,trustedIdentity:false}).enabled,false);
  assert.equal(liveCapabilities({...actor,id:randomUUID()}).enabled,false);
  await assert.rejects(changeRecipients(owner,{action:"add",phone:"+918111111111",confirmed:true},async()=>assert.fail()),/fixed/);
  const original=process.env.TAALPOST_LIVE_TEST_NUMBERS!;
  try {
    process.env.TAALPOST_LIVE_TEST_NUMBERS=original+",+918111111111";
    assert.equal(liveCapabilities(actor).enabled,false);
  } finally {process.env.TAALPOST_LIVE_TEST_NUMBERS=original;}
});

test("a signed terminal result reaches the right workspace after a lost receipt, even without a browser",async()=>{
  const actor={id:owner,name:"Test",email:"operator@example.test",trustedIdentity:true};
  const state=emptyWorkspace(actor);
  mutate(state,{type:"agent.save",name:"Test agent",brief:"Confirm a booking",language:"Hindi",voice:"Warm"});
  const phone="+919999999999",agentId=state.agents[0].id,id=randomUUID(),gatewayId=randomUUID();
  let headers=new Headers();
  const call=await submitLiveCall(actor,{id,phone,agentId,name:"Demo",confirmed:true},
    async transform=>{transform(state);return state;}, async (_url,opts)=>{
      headers=new Headers(opts?.headers);
      throw new Error("Synthetic lost response");
    });
  assert.equal(call.status,"unconfirmed");
  const token=headers.get("x-callwins-result"),key=headers.get("idempotency-key")!;
  const target=hostedResultTarget(token,key,phone,agentId);
  assert.deepEqual(target,{owner,id,phone,agentId});
  assert.equal(hostedResultTarget(token,randomUUID(),phone,agentId),undefined);
  assert.equal(hostedResultTarget(token+"x",key,phone,agentId),undefined);
  assert.equal(hostedResultTarget(token,key,"+918888888888",agentId),undefined);
  const carrierCharge={currency:"INR",amountMinor:132,billableSeconds:123};
  const result={id:gatewayId,status:"completed",duration:124,carrierCharge,transcript:[{speaker:"Contact",text:"Hello"}]};
  saveHostedResult(state,target!,gatewayId,result);
  assert.equal(call.status,"completed");
  assert.equal(call.gatewayId,gatewayId);
  assert.deepEqual(readVerifiedCarrierCharge(owner,call),carrierCharge);
  assert.equal(readVerifiedCarrierCharge(randomUUID(),call),undefined);
  saveHostedResult(state,target!,gatewayId,{...result,transcript:[]});
  assert.deepEqual(call.transcript,result.transcript);
  const different=randomUUID();
  assert.equal(saveHostedResult(state,target!,different,{...result,id:different}),false);
  assert.equal(call.gatewayId,gatewayId);
});

test("hosted callbacks require a signed, purpose-specific URL and jobs require server authorization",async()=>{
  const id=randomUUID();
  const path=["carrier",id,"answer"];
  const call=new Request(origin+"/?cap="+callbackSignature(token,id,"ring"),{method:"POST"});
  assert.equal((await hostedGateway(call,path)).status,403);
  assert.equal((await hostedGateway(new Request(origin),["caller-ids"])).status,401);
  assert.equal((await hostedGateway(new Request(origin,{method:"POST"}),["jobs"])).status,401);
  assert.equal((await hostedGateway(new Request(origin),["health"])).status,200);
});

test("idempotent reservations never dispatch twice or reuse a different call",async t=>{
  const job={id:randomUUID(),input:"{}",fingerprint:"first"};
  const key=randomUUID();
  t.mock.method(globalThis,"fetch",async (url:string,options:RequestInit)=>{
    if (options.method==="POST") return new Response(null,{status:409});
    return Response.json(url.includes("request_key") ? [job] : []);
  });
  assert.deepEqual(await reserveJob(job,key),{id:job.id,created:false});
  await assert.rejects(reserveJob({...job,fingerprint:"different"},key),/already in use/);
});

test("a late ring callback cannot overwrite an answer committed by another instance",async t=>{
  const id=randomUUID();
  let revision=0;
  t.mock.method(globalThis,"fetch",async (_url:string,options:RequestInit)=>{
    if (options.method==="PATCH") {
      revision++;
      return Response.json([]);
    }
    return Response.json([{id,revision,status:revision ? "connected" : "queued"}]);
  });
  const row=await changeJob(id,r=>r.status==="queued" ? {status:"ringing"} : undefined);
  assert.equal(row.status,"connected");
  assert.equal(revision,1);
});

test("hangup writes the conversation and settled charge through the hosted gateway with no poll",async t=>{
  const actor={id:owner,name:"Pilot",email:"pilot@example.test",trustedIdentity:true};
  let state=emptyWorkspace(actor);
  mutate(state,{type:"agent.save",name:"Check",brief:"Check audio",language:"Hindi",voice:"Warm"});
  const id=randomUUID(),gatewayId=randomUUID(),carrier=randomUUID();
  const input={id,phone:"+919999999999",agentId:state.agents[0].id,name:"Test",confirmed:true};
  let headers=new Headers();
  await submitLiveCall(actor,input,async transform=>{transform(state);return state;},async (_url,options)=>{
    headers=new Headers(options?.headers);
    return Response.json({id:gatewayId},{status:202});
  });
  const transcript=[{speaker:"Agent",text:"Hello"},{speaker:"Contact",text:"Good morning"}];
  const row={id:gatewayId,carrier,status:"connected",connected:Date.now()-12000,revision:0,
    input:JSON.stringify({...input,resultToken:headers.get("x-callwins-result")}),
    transcript:JSON.stringify(transcript),request_key:headers.get("idempotency-key")};
  const finished=Promise.withResolvers<Workspace>();
  const sent:string[]=[];
  t.mock.method(globalThis,"fetch",async (url:string,options:RequestInit)=>{
    sent.push(options.method ?? "GET");
    if (url.includes("/cdr/"+carrier)) return Response.json({data:{total_cost:0.44,billsec:12,currency:"INR",billing_status:"completed"}});
    if (url.includes("/callwins_voice_jobs?id=eq."+gatewayId)) {
      if (options.method==="PATCH") Object.assign(row,JSON.parse(String(options.body)));
      return Response.json([row]);
    }
    if (url.includes("/workspaces?") && url.includes("owner=eq."+owner)) {
      if (options.method==="GET") return Response.json([{data:state,revision:0}]);
      state=JSON.parse(String(options.body)).data;
      finished.resolve(state);
      return Response.json([{revision:1}]);
    }
    throw new Error("Unexpected request");
  });
  const path=["carrier",gatewayId,"hangup"];
  const request=new Request(origin+"/?cap="+callbackSignature(token,gatewayId,"hangup"),{
    method:"POST",body:new URLSearchParams({CallUUID:carrier,Duration:"12",CallStatus:"completed"})});
  assert.equal((await hostedGateway(request,path)).status,200);
  const timer=setTimeout(()=>finished.reject(new Error("Missing callback update")),4500);
  try {
    const saved=(await finished.promise).liveCalls![0];
    assert.equal(saved.status,"completed");
    assert.equal(saved.duration,12);
    assert.deepEqual(saved.transcript,transcript);
    assert.equal(readVerifiedCarrierCharge(owner,saved)?.amountMinor,44);
    assert.ok(sent.every(method=>method==="GET" || method==="PATCH"));
  } finally {clearTimeout(timer);}
});
