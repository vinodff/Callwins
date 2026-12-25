import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, test } from "node:test";
import { NextRequest } from "next/server";
import { GET, POST } from "../app/api/live/route";
import { GET as getRecipients, POST as saveRecipients } from "../app/api/live/recipients/route";
import { GET as loadWorkspace } from "../app/api/workspace/route";
import { emptyWorkspace, mutate } from "../lib/domain";
import { localRegister,localUpdate } from "../lib/local";
import { remoteUser } from "../lib/remote";
import type { Workspace } from "../lib/types";
import { changeRecipients, readRecipients } from "../lib-live/recipients";
import { liveCapabilities, presentLiveCall, refreshLiveCall, reviewLiveCall, submitLiveCall, type LiveOperator } from "../lib-live/workspace";

const phone="+919123450001";
const operator:LiveOperator={id:"operator-1",email:"operator@example.test",name:"Operator",trustedIdentity:true};
const gateway="https://test-gateway.invalid/jobs";
const project={name:"Example Heights",location:"Kompally",priceGuide:"From ₹75 lakh",details:"2 BHK homes",visitNotes:"Sales team confirms visit times"};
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

test("live requests use saved product answers and room tone, including the campaign path",async()=>{
  const product={language:"Telugu",name:"Sample",spokenName:"మేరా",answers:{overview:"Approved response",website:"example dot test"}};
  for (const campaign of [undefined,{id:randomUUID(),name:"List",brief:"Personalized brief"}]) {
    const {input,update,read}=fixtures();
    await update(state=>{
      const agent=state.agents[0];
      const change={...agent,type:"agent.save",language:"Telugu",product,roomTone:true};
      assert.throws(()=>mutate(state,{...change,property:project}),/one source/);
      mutate(state,change);
    });
    const call=await submitLiveCall(operator,{...input,product:{name:"Spoofed"}},update,async(_,init)=>{
      const payload=JSON.parse(String(init?.body));
      assert.deepEqual(payload.product,product);
      assert.equal(payload.roomTone,true);
      if (campaign) assert.equal(payload.brief,campaign.brief);
      return json({id:"product-call"});
    },campaign);
    assert.equal(call.status,"queued");
    assert.deepEqual((await read()).liveCalls?.[0].product,product);
  }
});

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

test("confirmed operator adds and removes normalized recipients, and removed numbers cannot be dialed",async()=>{
  const {input,update,read}=fixtures();
  process.env.TAALPOST_LIVE_TEST_NUMBERS=phone+", unconfigured";
  const addedNumber="+919123450046";
  await assert.rejects(changeRecipients(operator.id,{action:"add",phone:addedNumber},update),/permission/);
  await assert.rejects(changeRecipients(operator.id,{action:"add",phone:"+12025550100",confirmed:true},update),/Indian test number/);
  await update(s=>{mutate(s,{type:"contact.add",name:"Do not call",phone:"+919123450047"});mutate(s,{type:"contact.dnd",id:s.contacts[0].id,dnd:true});});
  await assert.rejects(changeRecipients(operator.id,{action:"add",phone:"+919123450047",confirmed:true},update),/do-not-call/);
  const added=await changeRecipients(operator.id,{action:"add",phone:"(91234) 50046",confirmed:true},update);
  assert.deepEqual(added,{numbers:[phone,addedNumber],canManage:true,phone:addedNumber});
  assert.deepEqual(await changeRecipients(operator.id,{action:"add",phone:addedNumber,confirmed:true},update),added);
  assert.deepEqual(readRecipients("different-user",await read()),[]);
  const saved=await read();
  const forged=structuredClone(saved);
  forged.liveRecipients!.numbers.push("+919123450047");
  assert.deepEqual(readRecipients(operator.id,forged),[]);
  await changeRecipients(operator.id,{action:"remove",phone},update);
  await assert.rejects(submitLiveCall(operator,input,update,noNetwork),/approved test number/);
  const accepted=await submitLiveCall(operator,{...input,phone:addedNumber},update,async()=>json({id:"added-recipient"}));
  assert.equal(accepted.phone,addedNumber);
  await changeRecipients(operator.id,{action:"remove",phone:addedNumber},update);
  assert.deepEqual(liveCapabilities(operator,await read()),{enabled:false,canManageRecipients:true,numbers:[]});
  const synced=await refreshLiveCall(operator,{id:accepted.id},read,update,async()=>json({
    id:"added-recipient",status:"completed",duration:3,transcript:[],
  }));
  assert.equal(synced.status,"completed");
});

test("a rejected caller ID releases the destination and preserves same-request call identity",async()=>{
  const {input,update}=fixtures();
  const choice="+918055550001";
  const rejected=await submitLiveCall(operator,{...input,callerId:choice},update,async(_url,init)=>{
    assert.equal(JSON.parse(String(init?.body)).callerId,choice);
    return Response.json({reason:"caller_id_unavailable"},{status:422});
  });
  assert.equal(rejected.status,"failed");
  assert.equal(rejected.callerId,choice);
  assert.match(rejected.summary || "",/active Vobiz caller ID/);
  const stable=await submitLiveCall(operator,{...input,id:input.id.toUpperCase(),callerId:choice},update,noNetwork);
  assert.equal(stable.id,input.id);
  assert.equal(stable.status,"failed");
  await assert.rejects(submitLiveCall(operator,{...input,callerId:"+918055550002"},update,noNetwork),/different call/);
  const fresh=await submitLiveCall(operator,{...input,id:randomUUID(),callerId:"+918055550002"},update,async()=>json({id:"alternative-caller"}));
  assert.equal(fresh.status,"queued");
});

test("channel rejection allows a fresh request while intermediary failures preserve the original request",async()=>{
  const {input,update}=fixtures();
  const busy=await submitLiveCall(operator,input,update,async()=>Response.json({reason:"channels_in_use"},{status:429}));
  assert.equal(busy.status,"failed");
  assert.match(busy.summary || "",/All call channels are in use/);
  const unavailable=await submitLiveCall(operator,{...input,id:randomUUID()},update,async()=>Response.json({reason:"voice_unconfigured"},{status:422}));
  assert.equal(unavailable.status,"failed");
  assert.match(unavailable.summary || "",/voice/);
  const id=randomUUID();
  const uncertain=await submitLiveCall(operator,{...input,id},update,async()=>new Response("Cloud proxy rate limit",{status:429}));
  assert.equal(uncertain.status,"unconfirmed");
  await assert.rejects(submitLiveCall(operator,{...input,id:randomUUID()},update,noNetwork),/already exists/);
});

test("legacy receipt requires its original gateway URL and migrates before a hostname change",async()=>{
  const {input,update,read}=fixtures();
  const job="existing-gateway-job";
  await submitLiveCall(operator,input,update,async()=>json({id:job}));
  await update(s=>{
    s.liveCalls![0].gatewayProof=createHmac("sha256",process.env.TAALPOST_TELEPHONY_TOKEN!)
      .update(JSON.stringify([gateway,operator.id,input.id,job])).digest("hex");
  });
  const revisedHost="https://other-gateway.invalid/jobs";
  process.env.TAALPOST_TELEPHONY_URL=revisedHost;
  await assert.rejects(refreshLiveCall(operator,{id:input.id},read,update,noNetwork),/could not be verified/);
  const report={id:job,status:"completed",duration:20,transcript:[]};
  process.env.TAALPOST_TELEPHONY_URL=gateway;
  const migrated=await refreshLiveCall(operator,{id:input.id},read,update,async()=>json(report));
  assert.match(migrated.gatewayProof || "",/^v2:[0-9a-f]{64}$/);
  process.env.TAALPOST_TELEPHONY_URL=revisedHost;
  const reply=await refreshLiveCall(operator,{id:input.id},read,update,async(url)=>{
    assert.equal(String(url),revisedHost+"/"+job);
    return json(report);
  });
  assert.equal(reply.status,"completed");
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
  await refreshLiveCall(operator,refresh,read,update,async()=>json({...report,status:"connected",duration:45}));
  const completed=await refreshLiveCall(operator,refresh,read,update,async(url,init)=>{
    assert.equal(String(url),gateway+"/job2");assert.equal(init?.method,"GET");return json(report);
  });
  assert.equal(completed.status,"completed");assert.equal(completed.duration,41);assert.deepEqual((await read()).liveCalls?.[0].transcript,report.transcript);
  const stale=await refreshLiveCall(operator,refresh,read,update,async()=>json({...report,status:"ringing",transcript:[],duration:0}));
  assert.equal(stale.status,"completed");assert.equal(stale.duration,41);
  await assert.rejects(refreshLiveCall(operator,refresh,read,update,async()=>new Response("not JSON")),/invalid status report/);
  await update(s=>{s.liveCalls![0].gatewayId="another-customers-job";});
  await assert.rejects(refreshLiveCall(operator,refresh,read,update,noNetwork),/could not be verified/);
});

test("older unanswered call reports never display ringing as talk time",async()=>{
  const {input,update,read}=fixtures();
  await submitLiveCall(operator,input,update,async()=>json({id:"missed"}));
  await update(state=>{Object.assign(state.liveCalls![0],{status:"no-answer",duration:24});});
  assert.equal(presentLiveCall((await read()).liveCalls![0]).duration,0);
  const refreshed=await refreshLiveCall(operator,{id:input.id},read,update,async()=>json({id:"missed",status:"no-answer",transcript:[],duration:24}));
  assert.equal(refreshed.duration,0);
});

test("a delayed failed-call response does not overwrite newer carrier duration",async()=>{
  const {input,update,read}=fixtures();
  await submitLiveCall(operator,input,update,async()=>json({id:"media-error"}));
  const refresh={id:input.id};
  const report={id:"media-error",status:"failed",duration:45,transcript:[]};
  await refreshLiveCall(operator,refresh,read,update,async()=>json(report));
  const started=Promise.withResolvers<void>();
  const respond=Promise.withResolvers<Response>();
  const pending=refreshLiveCall(operator,refresh,read,update,()=>{
    started.resolve();
    return respond.promise;
  });
  await started.promise;
  try {
    const recent=await refreshLiveCall(operator,refresh,read,update,async()=>json({...report,duration:40}));
    assert.equal(recent.duration,40);
  } finally { respond.resolve(json(report)); }
  assert.equal((await pending).duration,40);
});

test("AI review requires a completed conversation and a trusted receipt, then persists the first result",async()=>{
  const {input,update,read}=fixtures();
  await submitLiveCall(operator,input,update,async()=>json({id:"review-job"}));
  const request={action:"review",id:input.id};
  await assert.rejects(reviewLiveCall(operator,request,read,update,noNetwork),/completed call with a caller transcript/);
  const report={id:"review-job",status:"completed",duration:21,transcript:[{speaker:"Contact",text:"Call tomorrow."}]};
  await refreshLiveCall(operator,{id:input.id},read,update,async()=>json(report));
  await changeRecipients(operator.id,{action:"remove",phone},update);
  await assert.rejects(reviewLiveCall({...operator,trustedIdentity:false},request,read,update,noNetwork),/unavailable for this account/);
  await assert.rejects(reviewLiveCall(operator,request,read,update,async()=>new Response(null,{status:503})),{status:503});
  await assert.rejects(reviewLiveCall(operator,request,read,update,async()=>json({review:{summary:"Missing fields."}})),{status:502});
  const expected={summary:"The caller requested a callback.",nextStep:"Call tomorrow.",outcome:"callback"};
  const reviewed=await reviewLiveCall(operator,request,read,update,async(url,init)=>{
    assert.equal(String(url),gateway+"/review-job/review");
    assert.equal(init?.method,"POST");
    assert.equal(new Headers(init?.headers).get("Authorization"),"Bearer "+process.env.TAALPOST_TELEPHONY_TOKEN);
    return json({review:expected});
  });
  assert.deepEqual(presentLiveCall(reviewed).review,expected);
  assert.deepEqual((await read()).liveCalls?.[0].review,expected);
  assert.deepEqual((await reviewLiveCall(operator,request,read,update,noNetwork)).review,expected);
  await update(s=>{s.liveCalls![0].gatewayId="different-review-job";});
  await assert.rejects(reviewLiveCall(operator,request,read,update,noNetwork),/could not be verified/);
});

test("refreshing a completed property call stores extracted facts and one follow-up",async()=>{
  const {input,update,read}=fixtures();
  await update(state=>{state.agents[0].property=project;});
  await submitLiveCall(operator,input,update,async(url,init)=>{
    assert.equal(String(url),gateway+"/property");
    assert.deepEqual(JSON.parse(String(init?.body)).property,project);
    return json({id:"property-call"});
  });
  await update(state=>{state.agents[0].property={...project,name:"New project"};});
  const transcript=[{speaker:"Contact",text:"80 lakh. Call me on Saturday morning."}];
  const review={summary:"The customer requested a callback.",nextStep:"Confirm a Saturday time.",outcome:"callback",property:{budget:"80 lakh",callbackTime:"Saturday morning"}};
  let reviewRequests=0;
  const send:typeof fetch=async(url,init)=>{
    if (init?.method==="POST") {
      assert.equal(String(url),gateway+"/property-call/review");
      reviewRequests++;
      return json({review});
    }
    return json({id:"property-call",status:"completed",duration:21,transcript});
  };
  const refresh={id:input.id};
  const completed=await refreshLiveCall(operator,refresh,read,update,send);
  assert.equal(completed.status,"completed");
  assert.deepEqual(presentLiveCall(completed).review,review);
  await refreshLiveCall(operator,refresh,read,update,send);
  const followUps=(await read()).propertyFollowUps;
  assert.equal(followUps?.length,1);
  assert.equal(followUps[0].projectName,project.name);
  assert.equal(followUps[0].sourceCallId,input.id);
  assert.deepEqual(followUps[0].details,review.property);
  assert.equal(reviewRequests,1);
});

test("property review outages leave the completed call available for a manual retry",async()=>{
  const {input,update,read}=fixtures();
  await update(state=>{state.agents[0].property=project;});
  await submitLiveCall(operator,input,update,async()=>json({id:"property-retry"}));
  const transcript=[{speaker:"Contact",text:"Please ask a salesperson about availability."}];
  const review={summary:"The customer needs current availability.",nextStep:"Ask sales to check availability.",outcome:"unclear",property:{needsHuman:true}};
  let reviewRequests=0;
  const send:typeof fetch=async(_url,init)=>{
    if (init?.method==="POST") {
      reviewRequests++;
      return reviewRequests===1 ? new Response(null,{status:503}) : json({review});
    }
    return json({id:"property-retry",status:"completed",duration:21,transcript});
  };
  const refresh={id:input.id};
  const completed=await refreshLiveCall(operator,refresh,read,update,send);
  assert.equal(completed.status,"completed");
  assert.deepEqual(completed.transcript,transcript);
  assert.equal(completed.review,undefined);
  await refreshLiveCall(operator,refresh,read,update,send);
  assert.equal(reviewRequests,1);
  const reviewed=await reviewLiveCall(operator,refresh,read,update,send);
  assert.deepEqual(reviewed.review,review);
  assert.equal((await read()).propertyFollowUps?.length,1);
});

test("a legacy gateway cannot dial a property call with the project facts ignored",async()=>{
  const {input,update}=fixtures();
  await update(state=>{state.agents[0].property=project;});
  const rejected=await submitLiveCall(operator,input,update,async(url,init)=>{
    assert.equal(String(url),gateway+"/property");
    assert.equal(init?.method,"POST");
    return new Response(null,{status:404});
  });
  assert.equal(rejected.status,"failed");
  assert.match(rejected.summary || "",/Update the live calling gateway/);
  assert.equal(rejected.gatewayId,undefined);
});

test("a shop call snapshots only its owner's saved facts and fails closed with an old gateway",async()=>{
  const {input,update,read}=fixtures();
  const shop={name:"Neighborhood Repair",kind:"repair" as const,language:"Telugu" as const,services:"Fan and mixer repairs",priceNotes:"Inspection ₹150",hours:"",address:""};
  const approve=async (facts:typeof shop)=>{
    await update(state=>{
      mutate(state,{type:"shop.save",shop:facts});
      mutate(state,{type:"agent.save",...state.agents[0],useShopFacts:true});
    });
  };
  await approve(shop);
  const rejected=await submitLiveCall(operator,{...input,shop:{...shop,priceNotes:"A caller cannot set a price"}},update,async(url,init)=>{
    assert.equal(String(url),gateway+"/shop");
    const body=JSON.parse(String(init?.body));
    assert.deepEqual(body.shop,{name:shop.name,address:"",hours:"",services:shop.services,priceNotes:shop.priceNotes});
    assert.equal(body.property,undefined);
    return new Response(null,{status:404});
  });
  assert.equal(rejected.status,"failed");
  assert.match(rejected.summary || "",/Update the calling gateway/);
  assert.equal(rejected.gatewayId,undefined);
  await approve({...shop,priceNotes:"Inspection ₹200"});
  await submitLiveCall(operator,{...input,id:randomUUID()},update,async(url,init)=>{
    assert.equal(String(url),gateway+"/shop");
    assert.equal(JSON.parse(String(init?.body)).shop.priceNotes,"Inspection ₹200");
    return json({id:"shop-test-job"});
  });
  assert.equal((await read()).liveCalls?.find(call=>call.id===input.id)?.shop?.priceNotes,"Inspection ₹150");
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
  assert.equal((await getRecipients(req(undefined,false))).status,401);
  assert.deepEqual(await (await getRecipients(req())).json(),{numbers:[],canManage:false});
  assert.equal((await saveRecipients(req({action:"add",phone,confirmed:true}))).status,403);
  process.env.TAALPOST_LIVE_LOCAL_OPERATOR_IDS=user.user.id;
  assert.equal((await (await GET(req())).json()).enabled,true);
  const originDenied = new NextRequest("http://localhost/api/live/recipients",{method:"POST",headers:{Origin:"https://outside.invalid",Cookie:cookie,"Content-Type":"application/json"},
    body:JSON.stringify({action:"add",phone:"+919123450086",confirmed:true})});
  assert.equal((await saveRecipients(originDenied)).status,403);
  assert.deepEqual(await (await saveRecipients(req({action:"add",phone:"+91 91234 50086",confirmed:true}))).json(),
    {canManage:true,numbers:[phone,"+919123450086"],phone:"+919123450086"});
  assert.deepEqual(await (await GET(new NextRequest("http://localhost/api/live?capabilities=1",{headers:{Cookie:cookie}}))).json(),
    {canManageRecipients:true,numbers:[phone,"+919123450086"],enabled:true});
  const {input,update,read}=fixtures();
  await submitLiveCall(operator,input,update,async()=>json({id:"owned-job"}));
  const calls=(await read()).liveCalls;
  localUpdate(user.user.id,s=>{s.liveCalls=calls;});
  const workspace=await (await loadWorkspace(req())).json();
  assert.equal("liveCalls" in workspace,false);
  assert.equal("liveRecipients" in workspace,false);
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
        if ("is_anonymous" in traits) {
          assert.deepEqual(session,{user:null});
          continue;
        }
        assert.equal(session.verifiedEmail,expected);
        assert.equal(liveCapabilities({...session.user!,trustedIdentity:session.verifiedEmail===true}).enabled,expected);
      }
    }
  }finally{globalThis.fetch=original;}
});
