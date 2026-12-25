import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { NextRequest } from "next/server";
import { POST } from "../app/api/leads/[agentId]/route";
import { emptyWorkspace, intakeCallback, mutate } from "../lib/domain";
import type { Workspace } from "../lib/types";
import { submitLiveCall } from "../lib-live/workspace";

const owner=randomUUID(),phone="+919999999999",token=randomUUID();
const operator={id:owner,name:"Pilot",email:"pilot@example.test",trustedIdentity:true};
const input={name:"New customer",phone,source:"Form",mode:"callback",permissionToCall:true};
Object.assign(process.env,{
  TAALPOST_ENABLE_LIVE_CALLS:"true",CALLWINS_FIXED_TEST_OPERATOR_ID:owner,
  TAALPOST_LIVE_TEST_NUMBERS:phone,TAALPOST_TELEPHONY_TOKEN:randomUUID(),
  SUPABASE_URL:"https://database.example.test",SUPABASE_PUBLISHABLE_KEY:"fixture",SUPABASE_SECRET_KEY:"sb_secret_fixture",
  TAALPOST_TELEPHONY_URL:"https://voice.example.test/jobs",
});
function fixture() {
  const state=emptyWorkspace(operator);
  mutate(state,{type:"agent.save",name:"Test agent",brief:"Check the request",language:"Hindi",voice:"Warm"});
  return state;
}

test("manual lead requests deduplicate without dialing and recheck the number and opt-out before dispatch",async()=>{
  const state=fixture(),agentId=state.agents[0].id;
  assert.throws(()=>intakeCallback(state,agentId,input,undefined),/Idempotency/);
  assert.throws(()=>intakeCallback(state,agentId,{...input,permissionToCall:false},"a"),/agreed/);
  const {lead}=intakeCallback(state,agentId,input,"a");
  assert.equal(intakeCallback(state,agentId,input,"a").lead.id,lead.id);
  assert.equal(state.callbackLeads?.length,1);
  assert.equal(state.contacts.length,1);
  assert.equal(state.calls.length,0);
  assert.equal(state.liveCalls?.length ?? 0,0);
  assert.throws(()=>intakeCallback(state,agentId,{...input,name:"Changed"},"a"),/different callback/);
  const update=async(fn:(state:Workspace)=>void|false)=>{fn(state);return state;};
  const attempt={id:lead.id,agentId,phone,name:lead.name,confirmed:true};
  const noDial:typeof fetch=async()=>assert.fail("Unexpected carrier request");
  await assert.rejects(submitLiveCall(operator,{...attempt,name:"Another"},update,noDial),/different callback/);
  state.contacts[0].dnd=true;
  await assert.rejects(submitLiveCall(operator,attempt,update,noDial),/do-not-call/);
  assert.throws(()=>intakeCallback(state,agentId,input,"b"),/do-not-call/);
});

test("automatic lead delivery needs a dedicated opt-in and only one carrier reservation for parallel replays",async t=>{
  let state=fixture(),revision=0,requests=0;
  const agentId=state.agents[0].id;
  const callback=(data:Record<string,unknown>,access?:string,key="one")=>{
    const req=new NextRequest("https://app.example.test/api/leads/"+agentId,{method:"POST",
      headers:{"content-type":"application/json","x-lead-secret":state.leadSecret,"idempotency-key":key,...(access ? {"x-callback-token":access} : {})},
      body:JSON.stringify({...input,mode:"live-callback",callNow:true,...data})});
    return POST(req,{params:Promise.resolve({agentId})});
  };
  t.mock.method(globalThis,"fetch",async (url:string|URL,opts:RequestInit)=>{
    const target=new URL(url);
    if (target.hostname==="voice.example.test") {
      requests++;
      assert.equal(JSON.parse(String(opts.body)).phone,phone);
      return Response.json({id:randomUUID()},{status:202});
    }
    assert.equal(target.hostname,"database.example.test");
    if (target.pathname.startsWith("/auth/")) return Response.json({...operator,email_confirmed_at:new Date().toISOString()});
    if (target.searchParams.has("secret_hash")) return Response.json([{owner}]);
    assert.equal(target.searchParams.get("owner"),"eq."+owner);
    if (opts.method==="GET") return Response.json([{data:state,revision}]);
    if (target.searchParams.get("revision")!=="eq."+revision) return Response.json([]);
    state=JSON.parse(String(opts.body)).data;
    return Response.json([{revision:++revision}]);
  });
  delete process.env.CALLWINS_LIVE_LEAD_TOKEN;
  assert.equal((await callback({},token)).status,403);
  process.env.CALLWINS_LIVE_LEAD_TOKEN=token;
  process.env.CALLWINS_LIVE_LEAD_ROUTE=owner+"/"+randomUUID();
  assert.equal((await callback({},token)).status,403);
  process.env.CALLWINS_LIVE_LEAD_ROUTE=owner+"/"+agentId;
  assert.equal((await callback({})).status,403);
  assert.equal((await callback({callNow:false},token)).status,400);
  assert.equal((await callback({permissionToCall:false},token)).status,400);
  assert.equal((await callback({phone:"+918888888888"},token)).status,403);
  assert.equal(requests,0);
  const pair=await Promise.all([callback({},token),callback({},token)]);
  assert.deepEqual(pair.map(result=>result.status),[202,202]);
  const calls=await Promise.all(pair.map(result=>result.json()));
  assert.equal(calls[0].callId,calls[1].callId);
  assert.equal((await callback({},token)).status,202);
  assert.equal((await callback({source:"different"},token)).status,409);
  assert.equal(state.callbackLeads?.length,1);
  assert.equal(state.liveCalls?.length,1);
  assert.equal(state.liveCalls?.[0].status,"queued");
  assert.equal(requests,1);
});
