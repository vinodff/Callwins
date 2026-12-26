import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { emptyWorkspace } from "../lib/domain";
import { callbackSignature, type Config, type Turn } from "../lib-live/gateway-protocol";
import { hostedGateway } from "../lib-live/hosted-gateway";
import type { HostedJob } from "../lib-live/hosted-store";
import { createHandoffDialogue } from "../lib-live/handoff-dialogue";
import { handoffEvent, warmTransfer } from "../lib-live/handoff-carrier";
import { availability, changeHandoff, handoffView, recordCallback, withinHours } from "../lib-live/handoff-workspace";

const agentId=randomUUID(),owner=randomUUID(),phone="+919000000001",number="+919000000002",from="+919000000003";
const target={owner,id:randomUUID(),agentId,phone};
const context={topic:"installation",language:"Telugu" as const};
const now=new Date("2026-12-25T03:30:00.000Z");
const settings={action:"configure",number,start:"09:00",end:"18:00",days:[5],callbacks:true};

test("staff settings and callback requests are scoped, signed, opt-in, DND-aware, and manually closed",t=>{
  const env:Record<string,string>={
    TAALPOST_TELEPHONY_TOKEN:"test".repeat(12),TAALPOST_ENABLE_LIVE_CALLS:"true",
    CALLWINS_HOSTED_VOICE:"true",CALLWINS_ENABLE_HANDOFF:"false",
    CALLWINS_HANDOFF_NUMBERS:JSON.stringify({[owner]:{[agentId]:[number]}})
  };
  for (const [key,value] of Object.entries(env)) {
    const old=process.env[key];
    process.env[key]=value;
    t.after(()=>{if (old===undefined) delete process.env[key];else process.env[key]=old;});
  }
  const state=emptyWorkspace({id:owner,email:"test@example.invalid",name:"fixture"});
  state.agents.push({id:agentId,name:"Fixture",brief:"Help",language:"Telugu",voice:"Mira",createdAt:now.toISOString()});
  state.liveCalls=[{...target,status:"connected",name:"Fixture",agentName:"Mira",language:"Telugu",brief:"Help",duration:20,
    transcript:[],createdAt:now.toISOString(),dispatchAttempt:"test",dispatchLeaseUntil:0}];
  assert.equal(availability(state,target,from,now).callbacks,false);
  assert.throws(()=>changeHandoff(state,owner,agentId,{...settings,number:phone}),/verified/);
  assert.throws(()=>changeHandoff(state,owner,agentId,{...settings,start:"19:00"}),/time range/);
  assert.throws(()=>changeHandoff(state,owner,agentId,{...settings,timeZone:"Invalid/Zone"}),/time zone/);
  changeHandoff(state,owner,agentId,settings);
  assert.equal(availability(state,target,from,now).number,undefined);
  process.env.CALLWINS_ENABLE_HANDOFF="true";
  changeHandoff(state,owner,agentId,{...settings,timeZone:"UTC"});
  assert.equal(availability(state,target,from,now).number,undefined);
  changeHandoff(state,owner,agentId,settings);
  assert.equal(availability(state,target,from,now).number,number);
  assert.equal(availability(state,target,number,now).number,undefined);
  assert.equal(availability(state,{...target,owner:randomUUID()},from,now).number,undefined);
  assert.equal(withinHours(settings,new Date("2026-12-25T12:30:00.000Z")),false);
  assert.equal(withinHours(settings,new Date("2026-12-26T03:31:00.000Z")),false);
  recordCallback(state,target,context,"రేపు సాయంత్రం",now);
  assert.equal(recordCallback(state,target,context,"రేపు సాయంత్రం",now),false);
  assert.throws(()=>recordCallback(state,target,context,"later",now),/already requested/);
  assert.equal(handoffView(state,owner,agentId).requests.length,1);
  assert.deepEqual(handoffView(state,randomUUID(),agentId).requests,[]);
  state.contacts.push({id:randomUUID(),name:"Fixture",phone,createdAt:now.toISOString(),dnd:true});
  assert.throws(()=>recordCallback(state,target,context,"రేపు సాయంత్రం",now),/unavailable/);
  assert.equal(handoffView(state,owner,agentId).requests[0].phone,"");
  assert.equal(availability(state,target,from,now).number,undefined);
  const complete={action:"complete",id:target.id};
  changeHandoff(state,owner,agentId,complete);
  assert.ok(handoffView(state,owner,agentId).requests[0].closedAt);
  assert.equal(changeHandoff(state,owner,agentId,complete),false);
});

function dialogue(available=true) {
  const calls:string[]=[],saved:string[]=[],spoken:string[]=[];
  const history:Turn[]=[{speaker:"Contact",text:"ఇన్‌స్టాల్ ఎలా చేయాలి?"}];
  const handoff=createHandoffDialogue({
    async available(){return {number:available ? number : undefined,callbacks:true};},
    async transfer(to,ctx){calls.push(to);assert.equal(ctx.topic,"installation");return false;},
    async callback(ctx,when){saved.push(when);assert.equal(ctx.topic,"installation");}
  });
  function hear(text:string){spoken.push(text);history.push({speaker:"Agent",text});}
  handoff.bind(hear);
  async function ask(text:string,play=true) {
    history.push({speaker:"Contact",text});
    const answer=await handoff.respond(text,history,new AbortController().signal,"Telugu");
    if (play && answer) {hear(answer.text);answer.heard?.();}
    return answer?.text ?? "";
  }
  return {handoff,hear,history,calls,saved,spoken,ask};
}

test("only explicit assent after playback can attempt one transfer and failed transfer offers a manual callback",async()=>{
  const {calls,ask,spoken,saved}=dialogue();
  assert.match(await ask("మీ టీమ్‌తో మాట్లాడాలి",false),/కలప/);
  assert.equal(await ask("అవును"),"");
  assert.match(await ask("టీమ్‌కి కనెక్ట్ చెయ్యండి"),/కలప/);
  assert.match(await ask("అవును",false),/ట్రై/);
  assert.equal(calls.length,0);
  assert.match(await ask("connect to support"),/కలప/);
  assert.match(await ask("అవును"),/ట్రై/);
  await setImmediate();
  assert.deepEqual(calls,[number]);
  assert.match(spoken.at(-1)!,/తర్వాత కాల్/);
  assert.match(await ask("yes please"),/టైమ్/);
  assert.match(await ask("రేపు సాయంత్రం"),/ఇదే నంబర్/);
  assert.deepEqual(saved,[]);
  assert.match(await ask("అవును"),/రిక్వెస్ట్/);
  assert.deepEqual(saved,["రేపు సాయంత్రం"]);
  await ask("transfer me");
  assert.deepEqual(calls,[number]);
});

test("a polite acknowledgment without a time cannot hold the following topic hostage",async()=>{
  const {ask,saved,handoff}=dialogue(false);
  await ask("ఫోన్ చేయండి రేపు");
  assert.match(await ask("ఓకేనండి"),/ఇంకేమైనా/u);
  assert.equal(handoff.pending(),false);
  assert.equal(await ask("అవును"),"");
  assert.equal(await ask("నాకు రేపు పొద్దున ఇంటర్వ్యూ ఉంది, యాప్ ఎలా ఇన్‌స్టాల్ చేసుకోవాలి?"),"");
  assert.deepEqual(saved,[]);
});

test("a callback day survives a separate time answer and requires played confirmation",async()=>{
  for (const [time,expected] of [["ఐదు గంటలకు","రేపు ఐదు గంటలకు"],["ఇవాళ ఐదు గంటలకు","ఇవాళ ఐదు గంటలకు"]]) {
    const {ask,saved}=dialogue(false);
    assert.match(await ask("ఫోన్ చేయండి రేపు"),/రేపు.*టైమ్/u);
    assert.match(await ask(time),/ఇదే నంబర్/u);
    assert.deepEqual(saved,[]);
    await ask("అవును");
    assert.deepEqual(saved,[expected]);
  }
});

test("after hours, preserve caller choices and decline alternative numbers, new questions or interrupted requests",async()=>{
  const {ask,spoken,calls,saved,handoff,hear,history}=dialogue(false);
  assert.match(await ask("transfer me"),/తర్వాత కాల్/);
  assert.equal(await ask("కాదు, వాట్సాప్‌లో పంపండి"),"");
  assert.equal(await ask("yes"),"");
  assert.equal(await ask("Are you a human?"),"");
  assert.equal(await ask("don't call me back"),"");
  assert.equal(handoff.requested("రేపు కాల్ చేయండి"),true);
  assert.match(await ask("call me later"),/టైమ్/);
  assert.match(await ask("tomorrow on another number"),/మాత్రమే/);
  assert.match(await ask("tomorrow at 5",false),/ఇదే నంబర్/);
  assert.equal(await ask("yes"),"");
  const first=handoff.observe("సారీ అండి, సరిగ్గా అర్థం కాలేదు. ఇంకోసారి చెప్తారా?",history,"Telugu");
  hear(first);
  assert.match(handoff.observe("ఏ విషయం గురించో కొంచెం వివరంగా చెప్తారా అండి?",history,"Telugu"),/టీమ్/);
  const held=handoff.observe("ఆ ధర ఇంకా కన్ఫర్మ్ కాలేదండి.",history,"Telugu");
  hear(held);
  assert.match(spoken.at(-1)!,/ధర ఇంకా కన్ఫర్మ్ కాలేదండి.*టీమ్/);
  assert.equal(await ask("no, how much is it?"),"");
  assert.deepEqual(calls,[]);
  assert.deepEqual(saved,[]);
});

test("backchannels, an expired confirmation and assent to a different action cannot dispatch or save",async t=>{
  const {calls,ask,saved}=dialogue();
  await ask("connect to your team");
  for (const text of ["హా","yeah","చెప్పండి","ok"]) assert.match(await ask(text),/కలప/);
  assert.deepEqual(calls,[]);
  await ask("call me back tomorrow");
  for (const text of ["హా","yeah","చెప్పండి","connect me"]) assert.match(await ask(text),/ఇదే నంబర్/);
  const clock=Date.now();
  t.mock.method(Date,"now",()=>clock+31_000);
  assert.equal(await ask("అవును"),"");
  assert.deepEqual(saved,[]);
  assert.deepEqual(calls,[]);
});

function fixture() {
  const staff=randomUUID(),carrier=randomUUID(),id=randomUUID();
  const job:HostedJob={id,request_key:randomUUID(),carrier,created:Date.now(),connected:Date.now(),revision:0,
    media_claimed:true,charge:null,review:null,status:"connected",duration:0,transcript:"[]",input:"{}",summary:"",fingerprint:"fixture"};
  const config:Config={authId:"fixture",authToken:"fixture",origin:"https://test.invalid",token:"secret",database:"",from,maxCalls:1};
  const callback=(name:string)=>config.origin+"/"+name+"?a=b&c=d";
  const update:Parameters<typeof handoffEvent>[6]=async(key,transform)=>{
    assert.equal(key,id);
    const patch=transform(job);
    if (patch) Object.assign(job,patch);
    return job;
  };
  const event=(purpose:string,uuid:string,data:Record<string,string>={})=>handoffEvent(id,purpose,uuid,data,callback,240,update);
  const entered=(uuid:string)=>event(uuid===carrier ? "customer-room" : "staff-room",uuid,{
    ConferenceName:job.handoff!.room,ConferenceAction:"enter",ConferenceFirstMember:String(uuid!==carrier)
  });
  const controller=new AbortController();
  const input={config,job,from,number,context,callback,limit:240,signal:controller.signal,authorized:async()=>true};
  const io={read:async()=>job,update,wait:async()=>undefined};
  return {input,io,event,entered,job,staff,carrier,controller};
}

test("hosted staff callbacks reject a foreign job, wrong capability, wrong carrier leg or missing authentication",async t=>{
  const {job,staff,carrier}=fixture();
  job.handoff={...context,number,room:"verified",staff,phase:"prompt",deadline:Date.now()+10000};
  const origin="https://voice.example.invalid",token="fixture".repeat(8);
  const env:Record<string,string>={
    CALLWINS_HOSTED_VOICE:"true",TAALPOST_TELEPHONY_TOKEN:token,TAALPOST_GATEWAY_PUBLIC_URL:origin,
    VOBIZ_AUTH_ID:"fixture",VOBIZ_AUTH_TOKEN:"fixture",VOBIZ_FROM_NUMBER:from,CARTESIA_API_KEY:"fixture",
    CARTESIA_VOICE_ID:"fixture",SARVAM_API_KEY:"fixture",SUPABASE_URL:"https://db.example.invalid",SUPABASE_SECRET_KEY:"sb_secret_fixture"
  };
  for (const [key,value] of Object.entries(env)) {
    const old=process.env[key];
    process.env[key]=value;
    t.after(()=>{if (old===undefined) delete process.env[key];else process.env[key]=old;});
  }
  let reads=0;
  t.mock.method(globalThis,"fetch",async (url:string,options:RequestInit)=>{
    assert.equal(new URL(url).origin,"https://db.example.invalid");
    if (options.method==="GET") reads++;
    if (options.method==="PATCH") Object.assign(job,JSON.parse(String(options.body)));
    return Response.json([job]);
  });
  const submit=(cap:string,leg=staff)=>hostedGateway(new Request(origin+"/?cap="+cap,{
    method:"POST",body:new URLSearchParams({CallUUID:leg,Digits:"1"})
  }),["carrier",job.id,"staff-key"]);
  for (const cap of ["",callbackSignature(token,job.id,"answer"),callbackSignature(token,randomUUID(),"staff-key")]) {
    assert.equal((await submit(cap)).status,403);
  }
  assert.equal(reads,0);
  const key=callbackSignature(token,job.id,"staff-key");
  assert.equal((await submit(key,carrier)).status,403);
  assert.equal(job.handoff.phase,"prompt");
  assert.match(await (await submit(key)).text(),/<Conference/);
  assert.equal(job.handoff.phase,"accepted");
  assert.doesNotMatch(await (await submit(key)).text(),/<Conference/);
});

test("two-leg carrier simulation binds staff, requires DTMF and conference entry before redirect, then confirms both legs",async()=>{
  const {input,io,event,entered,job,staff,carrier}=fixture();
  const requests:string[]=[];
  const send:typeof fetch=async (url,init)=>{
    requests.push(String(url));
    const body=JSON.parse(String(init?.body));
    if (requests.length===1) {
      assert.equal(body.to,number);
      assert.equal(body.ring_timeout,14);
      await assert.rejects(event("staff-answer",staff,{To:phone}),/Invalid/);
      const prompt=await event("staff-answer",staff,{To:number});
      assert.match(prompt,/Gather.*dtmf.*numDigits="1".*installation/);
      assert.doesNotMatch(prompt,/Conference|\+91/);
      await assert.rejects(event("staff-key",randomUUID(),{Digits:"1"}),/Invalid/);
      assert.match(await event("staff-key",staff,{Digits:"1"}),/stayAlone="true"/);
      assert.equal(job.handoff?.phase,"accepted");
      await assert.rejects(event("staff-room",staff,{ConferenceName:"foreign",ConferenceAction:"enter"}),/Invalid/);
      await entered(staff);
      return Response.json({request_uuid:randomUUID()});
    }
    assert.ok(String(url).endsWith(carrier+"/"));
    assert.equal(body.legs,"aleg");
    assert.match(body.aleg_url,/customer-join/);
    await assert.rejects(event("customer-join",staff),/Invalid/);
    assert.match(await event("customer-join",carrier),/stayAlone="false"/);
    assert.equal(job.handoff?.phase,"joining");
    await entered(carrier);
    return Response.json({accepted:true});
  };
  assert.equal(await warmTransfer(input,{...io,send}),true);
  assert.equal(job.handoff?.phase,"joined");
  assert.equal(await warmTransfer(input,{...io,send}),false);
  assert.equal(requests.length,2);
});

test("busy, silence, rejected key, abort, provider outage, staff exit and revoked access never trigger another dial",async()=>{
  for (const scenario of ["busy","silence","decline","abort","outage","exit","revoked"]) {
    const {input,io,event,entered,job,staff,carrier,controller}=fixture();
    let calls=0,resume="";
    const send:typeof fetch=async (url,init)=>{
      if (init?.method==="DELETE") {
        assert.ok(String(url).endsWith(staff+"/"));
        return Response.json({});
      }
      if (String(url).endsWith(carrier+"/")) {
        assert.equal(scenario,"exit");
        await event("staff-end",staff);
        resume=await event("customer-join",carrier);
        controller.abort();
        return Response.json({});
      }
      calls++;
      if (scenario==="outage") throw Error("fixture rejection");
      if (scenario==="busy") await event("staff-end",staff,{To:number});
      else {
        await event("staff-answer",staff,{To:number});
        if (scenario==="abort") controller.abort();
        else if (scenario==="silence") await event("staff-key",staff,{Digits:""});
        else if (scenario==="decline") await event("staff-key",staff,{Digits:"2"});
        else {await event("staff-key",staff,{Digits:"1"});await entered(staff);}
        if (scenario==="revoked") input.authorized=async()=>false;
      }
      return Response.json({request_uuid:randomUUID()});
    };
    assert.equal(await warmTransfer(input,{...io,send}),false);
    assert.equal(calls,1);
    assert.equal(job.status,"connected");
    if (scenario==="exit") assert.match(resume,/Stream.*wss:.*resume/);
    else assert.equal(job.handoff?.phase,"failed",scenario);
  }
});
