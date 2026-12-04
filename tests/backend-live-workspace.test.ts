import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, test } from "node:test";
import { NextRequest } from "next/server";
import { GET, POST } from "../app/api/live/route";
import { GET as loadWorkspace } from "../app/api/workspace/route";
import { emptyWorkspace, mutate } from "../lib/domain";
import { localRegister,localUpdate } from "../lib/local";
import { remoteUser } from "../lib/remote";
import type { Workspace } from "../lib/types";
import { liveCapabilities, presentLiveCall, refreshLiveCall, submitLiveCall, type LiveOperator } from "../lib-live/workspace";

const phone="+919123450001";
const operator:LiveOperator={id:"operator-1",email:"operator@example.test",name:"Operator",trustedIdentity:true};
const gateway="https://test-gateway.invalid/jobs";
process.env.TAALPOST_DB_PATH=join(mkdtempSync(join(tmpdir(),"taalpost-live-workspace-")),"private.sqlite");

beforeEach(()=>{
  Object.assign(process.env,{TAALPOST_ENABLE_LIVE_CALLS:"true",TAALPOST_TELEPHONY_URL:gateway,TAALPOST_TELEPHONY_TOKEN:"unit-test-only-gateway-token-32-characters",
    TAALPOST_LIVE_OPERATOR_EMAILS:operator.email,TAALPOST_LIVE_TEST_NUMBERS:phone,TAALPOST_LIVE_LOCAL_OPERATOR_IDS:""});
  for (const key of ["SUPABASE_URL","SUPABASE_PUBLISHABLE_KEY","SUPABASE_ANON_KEY","SUPABASE_SERVICE_ROLE_KEY","SUPABASE_SECRET_KEY","TAALPOST_LIVE_RECORD_KEY"]) delete process.env[key];
});
function fixtures() {
  let state=emptyWorkspace(operator);
  mutate(state,{type:"agent.save",name:"Test employee",brief:"Confirm a booking",language:"Hindi",voice:"Warm"});
  const update=async(transform:(s:Workspace)=>void|false)=>{
    const copy=structuredClone(state);
    if(transform(copy)!==false)state=copy;
    return structuredClone(state);
  };
  const read=async()=>structuredClone(state);
  const input={action:"queue",id:randomUUID(),phone,name:"Test recipient",agentId:state.agents[0].id,confirmed:true};
  return {update,read,input};
}
const noNetwork:typeof fetch=async()=>{throw new Error("Unexpected network request");};
const json=(body:unknown)=>Response.json(body);

test("live tests require trusted operator identity, approved Indian number, confirmation and contact calling permission",async()=>{
  const {input,update,read}=fixtures();
  for(const identity of [{...operator,trustedIdentity:false},{...operator,email:"other@example.test"},{...operator,email:"guest@demo.invalid"}]){
    assert.equal(liveCapabilities(identity).enabled,false);
    await assert.rejects(submitLiveCall(identity,input,update,noNetwork),/unavailable/);
  }
  assert.equal(liveCapabilities(operator).enabled,true);
  await assert.rejects(submitLiveCall(operator,{...input,confirmed:false},update,noNetwork),/Confirm/);
  await assert.rejects(submitLiveCall(operator,{...input,phone:"+12025550100"},update,noNetwork),/approved/);
  await update(s=>{mutate(s,{type:"contact.add",name:"No calls",phone});mutate(s,{type:"contact.dnd",id:s.contacts[0].id,dnd:true});});
  await assert.rejects(submitLiveCall(operator,input,update,noNetwork),/do-not-call/);
  assert.equal((await read()).liveCalls,undefined);
  process.env.TAALPOST_LIVE_TEST_NUMBERS="+12025550100";
  assert.equal(liveCapabilities(operator).enabled,false);
});

test("persisted requests reuse the gateway UUID through an uncertain receipt; changed or overlapping requests are rejected",async()=>{
  const {input,update,read}=fixtures();
  const keys:string[]=[];
  const send:typeof fetch=async(url,init)=>{
    assert.equal(String(url),gateway);
    keys.push(new Headers(init?.headers).get("Idempotency-Key") || "");
    assert.match(keys.at(-1)!,/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/);
    assert.equal((await read()).liveCalls?.[0].status,"submitting");
    if(keys.length===1)throw new TypeError("transport interrupted after dispatch");
    return json({id:"job1"});
  };
  const uncertain=await submitLiveCall(operator,input,update,send);
  assert.equal(uncertain.status,"unconfirmed");
  assert.equal((await submitLiveCall(operator,input,update,noNetwork)).status,"unconfirmed");
  await assert.rejects(submitLiveCall(operator,{...input,name:"Different recipient"},update,noNetwork),/different call/);
  await assert.rejects(submitLiveCall(operator,{...input,id:randomUUID()},update,noNetwork),/already exists/);
  const retry={action:"retry",id:input.id,confirmed:true};
  const saved=await submitLiveCall(operator,retry,update,send);
  assert.equal(saved.status,"queued");assert.deepEqual(keys,[keys[0],keys[0]]);
  assert.equal((await submitLiveCall(operator,retry,update,noNetwork)).gatewayId,"job1");
  const view=presentLiveCall(saved);
  assert.equal(view.hasReceipt,true);
  for(const secret of ["brief","gatewayProof","gatewayId","dispatchAttempt"])assert.equal(secret in view,false);
});

test("carrier updates are receipt-bound, persist actual transcripts and never roll back a terminal state",async()=>{
  const {input,update,read}=fixtures();
  await submitLiveCall(operator,input,update,async()=>json({id:"job2"}));
  const refresh={action:"refresh",id:input.id};
  const report={id:"job2",status:"completed",duration:41,summary:"Asked for a callback.",transcript:[{speaker:"Agent",text:"Hello"},{speaker:"Contact",text:"Call me later."}]};
  const completed=await refreshLiveCall(operator,refresh,read,update,async(url,init)=>{
    assert.equal(String(url),gateway+"/job2");assert.equal(init?.method,"GET");return json(report);
  });
  assert.equal(completed.status,"completed");assert.deepEqual((await read()).liveCalls?.[0].transcript,report.transcript);
  const stale=await refreshLiveCall(operator,refresh,read,update,async()=>json({...report,status:"ringing",transcript:[],duration:0}));
  assert.equal(stale.status,"completed");assert.equal(stale.duration,41);
  await update(s=>{s.liveCalls![0].gatewayId="another-customers-job";});
  await assert.rejects(refreshLiveCall(operator,refresh,read,update,noNetwork),/could not be verified/);
});

test("live API requires session and provisioned local identity; workspace JSON excludes gateway internals",async()=>{
  const user=await localRegister(operator.email,operator.name,"long test password");
  const cookie="taalpost_access="+user.access;
  function req(body?:unknown,withSession=true) {
    return new NextRequest("http://localhost/api/live",{method:body?"POST":"GET",headers:{"Content-Type":"application/json",Cookie:withSession?cookie:""},body:body?JSON.stringify(body):undefined});
  }
  assert.equal((await GET(req(undefined,false))).status,401);
  assert.equal((await (await GET(req())).json()).enabled,false);
  assert.equal((await POST(req({action:"queue"}))).status,403);
  process.env.TAALPOST_LIVE_LOCAL_OPERATOR_IDS=user.user.id;
  assert.equal((await (await GET(req())).json()).enabled,true);
  const {input,update,read}=fixtures();
  await submitLiveCall(operator,input,update,async()=>json({id:"owned-job"}));
  const calls=(await read()).liveCalls;
  localUpdate(user.user.id,s=>{s.liveCalls=calls;});
  assert.equal("liveCalls" in await (await loadWorkspace(req())).json(),false);
  const history=await (await GET(req())).json(); assert.equal(history.calls.length,1);assert.equal("gatewayProof" in history.calls[0],false);
});

test("Supabase user lookup and token refresh accept confirmed, non-anonymous identity for live access",async()=>{
  process.env.SUPABASE_URL="https://mock.invalid";process.env.SUPABASE_ANON_KEY="test";
  const original=globalThis.fetch;
  try{
    const account={id:operator.id,email:operator.email,user_metadata:{name:operator.name}};
    for(const [traits,expected] of [[{},false],[{email_confirmed_at:"2026-01-01T00:00:00Z"},true],[{is_anonymous:true,email_confirmed_at:"2026-01-01T00:00:00Z"},false]] as const){
      const user={...account,...traits};
      globalThis.fetch=async url=>String(url).includes("/token?") ? json({user,access_token:"access",refresh_token:"refresh"}) : json(user);
      for(const session of [await remoteUser("access"),await remoteUser(undefined,"refresh")]){
        assert.equal(session.verifiedEmail,expected);
        assert.equal(liveCapabilities({...session.user!,trustedIdentity:session.verifiedEmail===true}).enabled,expected);
      }
    }
  }finally{globalThis.fetch=original;}
});
