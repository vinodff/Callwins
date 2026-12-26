import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import test from "node:test";
import { WebSocket } from "ws";
import { acceptStream, claimStream, issueRestart, recoverSilentCall } from "../lib-live/hosted-media";
import { callbackSignature, configFromEnv, streamXml } from "../lib-live/gateway-protocol";
import { hostedGateway } from "../lib-live/hosted-gateway";
import type { changeJob, HostedJob } from "../lib-live/hosted-store";

const origin="https://voice.example.test",token="x".repeat(40);
Object.assign(process.env,{
  CALLWINS_HOSTED_VOICE:"true",TAALPOST_ENABLE_LIVE_CALLS:"true",TAALPOST_GATEWAY_PUBLIC_URL:origin,
  TAALPOST_TELEPHONY_TOKEN:token,VOBIZ_AUTH_ID:"fixture",VOBIZ_AUTH_TOKEN:"fixture",
  VOBIZ_FROM_NUMBER:"+919123456789",CARTESIA_API_KEY:"fixture",CARTESIA_VOICE_ID:"fixture",SARVAM_API_KEY:"fixture",
  SUPABASE_URL:"https://db.example.test",SUPABASE_SECRET_KEY:"sb_secret_fixture",
});
const config=configFromEnv();
const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));

function fixture() {
  const carrier=randomUUID(),id=randomUUID();
  const job:HostedJob={id,carrier,created:Date.now()-12000,connected:Date.now()-4700,media_claimed:false,media_restart:null,
    input:"{}",status:"connected",revision:1,review:null,charge:null,fingerprint:"fixture",request_key:randomUUID(),
    transcript:"[]",duration:0,summary:""};
  const update:typeof changeJob=async (key,fn)=>{
    assert.equal(key,id);
    const patch=fn({...job});
    if (patch) Object.assign(job,patch,{revision:job.revision+1});
    return {...job};
  };
  const url=(purpose:string)=>origin+"/api/voice/carrier/"+id+"/"+purpose+"?cap="+callbackSignature(token,id,purpose);
  const sent:{url:string;method?:string;body:Record<string,string>}[]=[];
  const send:typeof fetch=async (address,init)=>{
    sent.push({url:String(address),method:init?.method,body:JSON.parse(String(init?.body))});
    return new Response(null,{status:202});
  };
  const io={send,update,wait:async()=>{}};
  const recover=()=>recoverSilentCall({...job},config,url("restart"),io);
  const start={event:"start",start:{callId:carrier,streamId:"stream",mediaFormat:{encoding:"audio/x-mulaw",sampleRate:8000}}};
  return {job,update,id,carrier,sent,io,url,recover,start};
}

function socket() {
  const ws=Object.assign(new EventEmitter(),{
    readyState:WebSocket.OPEN as number,
    ping(){ws.emit("pong");},
    close(){ws.readyState=WebSocket.CLOSED;ws.emit("close");},
  });
  return {ws:ws as unknown as WebSocket,receive:(event:object)=>ws.emit("message",Buffer.from(JSON.stringify(event)),false)};
}

test("silent 101 does not claim the call, a single A-leg restart wins and old starts are fenced",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const f=fixture(),old=socket(),replacement=socket();
  let handlers=0;
  acceptStream(old.ws,f.id,"media",()=>{handlers++;},f.update);
  old.receive({event:"connected"});
  assert.equal(f.job.media_claimed,false);
  await Promise.all([f.recover(),f.recover()]);
  assert.deepEqual(f.sent,[{url:"https://api.vobiz.ai/api/v1/Account/fixture/Call/"+f.carrier+"/",method:"POST",
    body:{legs:"aleg",aleg_url:f.url("restart"),aleg_method:"POST"}}]);
  await assert.rejects(issueRestart(f.id,randomUUID(),f.update));
  await issueRestart(f.id,f.carrier,f.update);
  assert.equal((await issueRestart(f.id,f.carrier,f.update)).media_restart,"issued");
  old.receive(f.start);
  acceptStream(replacement.ws,f.id,"reconnected",()=>{handlers++;},f.update);
  replacement.receive(f.start);
  await tick();
  t.mock.timers.tick(9100);
  assert.equal(handlers,1);
  assert.equal(f.job.media_claimed,true);
  await assert.rejects(issueRestart(f.id,f.carrier,f.update));
  assert.equal(old.ws.readyState,WebSocket.CLOSED);
  assert.equal(f.job.status,"connected");
  await assert.rejects(claimStream(f.id,f.carrier,"reconnected",()=>true,f.update));
  await f.recover();
  assert.equal(f.sent.length,1);
});

test("a delayed valid start survives the old eight-second timeout, buffers early audio, and cancels recovery",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const f=fixture(),s=socket(),events:string[]=[];
  const gate=Promise.withResolvers<void>();
  acceptStream(s.ws,f.id,"media",()=>{
    s.ws.on("message",raw=>events.push(JSON.parse(raw.toString()).event));
  },async (id,fn)=>{await gate.promise;return f.update(id,fn);});
  t.mock.timers.tick(8100);
  s.receive(f.start);
  s.receive({event:"media",media:{payload:"////"}});
  assert.deepEqual(events,[]);
  gate.resolve();
  await tick();
  assert.deepEqual(events,["start","media"]);
  await f.recover();
  assert.equal(f.sent.length,0);
});

test("silent timeout, invalid identity, unsupported codec and socket close never consume the session",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  for (const kind of ["silent","call","format","close"]) {
    const f=fixture(),s=socket();
    let attaches=0;
    acceptStream(s.ws,f.id,"media",()=>{attaches++;},f.update);
    if (kind==="call") f.start.start.callId=randomUUID();
    if (kind==="format") f.start.start.mediaFormat.sampleRate=16000;
    if (kind!=="silent") s.receive(f.start);
    if (kind==="close") s.ws.close();
    await tick();
    t.mock.timers.tick(9200);
    assert.equal(attaches,0);
    assert.equal(f.job.media_claimed,false);
    assert.equal(s.ws.readyState,WebSocket.CLOSED);
  }
});

test("a watchdog that loses a revision race, sees a hangup or is already too late cannot redirect",async()=>{
  for (const state of ["audio","hangup","expired","duplicate"]) {
    const f=fixture();
    f.io.wait=async()=>{
      if (state==="audio") f.job.media_claimed=true;
      if (state==="hangup") f.job.status="completed";
      if (state==="expired") f.job.connected=Date.now()-20000;
      if (state==="duplicate") f.job.media_restart="issued";
    };
    await f.recover();
    assert.equal(f.sent.length,0);
  }
});

test("no re-POST on an uncertain redirect and one signed callback can recover it",async()=>{
  const f=fixture();
  let sent=0;
  f.io.send=async()=>{sent++;throw Error("lost response");};
  await f.recover();
  await f.recover();
  assert.equal(sent,1);
  await issueRestart(f.id,f.carrier,f.update);
  assert.equal(f.job.media_restart,"issued");
});

test("a slow reservation cannot issue a stale redirect",async t=>{
  t.mock.timers.enable({apis:["Date"],now:Date.now()});
  const f=fixture();
  f.io.update=async (id,fn)=>{
    const row=await f.update(id,fn);
    t.mock.timers.tick(6000);
    return row;
  };
  await f.recover();
  assert.equal(f.sent.length,0);
  assert.equal(f.job.media_restart,"declined");
});

test("a valid original arriving during the redirect waits for a callback or takes the unclaimed stream",async t=>{
  t.mock.timers.enable({apis:["Date","setTimeout"],now:Date.now()});
  const f=fixture();
  await f.recover();
  const late=claimStream(f.id,f.carrier,"media",()=>true,f.update);
  await tick();
  assert.equal(f.job.media_claimed,false);
  t.mock.timers.tick(3600);
  assert.equal((await late).media_claimed,true);
  assert.equal(f.sent.length,1);
});

test("early 20 ms packets survive the entire redirect grace period in order",async t=>{
  t.mock.timers.enable({apis:["Date","setTimeout"],now:Date.now()});
  const f=fixture(),s=socket();
  const packets:number[]=[];
  await f.recover();
  acceptStream(s.ws,f.id,"media",()=>{
    s.ws.on("message",raw=>{const msg=JSON.parse(raw.toString());if (msg.event==="media") packets.push(msg.sequenceNumber);});
  },f.update);
  s.receive(f.start);
  await tick();
  for (let i=0;i<165;i++) {
    s.receive({event:"media",streamId:"stream",sequenceNumber:i,media:{track:"inbound",payload:Buffer.alloc(160,255).toString("base64")}});
    t.mock.timers.tick(20);
  }
  await tick();
  assert.equal(f.job.media_claimed,true);
  assert.deepEqual(packets,Array.from({length:165},(_,i)=>i));
});

test("lost redirect and lost callback let a late original start recover without another request",async t=>{
  t.mock.timers.enable({apis:["Date"],now:Date.now()});
  const f=fixture();
  let requests=0;
  f.io.send=async()=>{requests++;throw Error("response lost");};
  await f.recover();
  assert.equal(f.job.media_restart,"requested");
  t.mock.timers.tick(3500);
  const recovered=await claimStream(f.id,f.carrier,"media",()=>true,f.update);
  assert.equal(recovered.media_claimed,true);
  assert.equal(recovered.media_restart,"declined");
  await assert.rejects(issueRestart(f.id,f.carrier,f.update));
  await f.recover();
  assert.equal(requests,1);
});

test("a failed attach releases only its own claim before any audio flows",async()=>{
  const f=fixture(),s=socket();
  acceptStream(s.ws,f.id,"media",()=>{throw Error("attachment failed");},f.update);
  s.receive(f.start);
  await tick();
  assert.equal(f.job.media_claimed,false);
  assert.equal(s.ws.readyState,WebSocket.CLOSED);
  assert.equal((await claimStream(f.id,f.carrier,"media",()=>true,f.update)).media_claimed,true);
});

test("hosted carrier XML enables bounded retries and signed status callbacks cannot authorize a restart",async()=>{
  const f=fixture();
  const xml=streamXml(f.url("media").replace("https:","wss:"),240,f.url("stream-status"));
  assert.match(xml,/maxRetries="1"/);
  assert.ok(xml.includes('statusCallbackUrl="'+f.url("stream-status")+'"'));
  const req=new Request(f.url("stream-status"),{method:"POST",body:new URLSearchParams({CallUUID:f.carrier,Event:"PlayedStream"})});
  assert.equal((await hostedGateway(req.clone(),["carrier",f.id,"restart"])).status,403);
  assert.equal((await hostedGateway(req,["carrier",f.id,"stream-status"])).status,200);
});
