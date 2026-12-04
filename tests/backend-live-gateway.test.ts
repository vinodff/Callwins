import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { WebSocket } from "ws";
import { createGateway } from "../lib-live/gateway";
import type { RecognitionCallbacks, SpeechProvider } from "../lib-live/speech";

const token="test-only-credential-for-local-http-fixtures";
const carrierId=randomUUID();
const input={phone:"+12025550122",contactName:"Demo contact",agentId:randomUUID(),language:"Hindi",brief:"Ask whether they would like to book an appointment."};
const config={token,origin:"https://gateway.example.test",from:"+12025550121",authId:"test-id",authToken:"test-token",maxCalls:1};
interface CarrierRequest { answer_url:string; ring_url:string; hangup_url:string; to:string }
async function start(database=":memory:", uncertain=false) {
  const carrier:CarrierRequest[]=[];
  const fixture:{callbacks?:RecognitionCallbacks;buffers:Buffer[];closed:boolean;prompts:string[]}={buffers:[],closed:false,prompts:[]};
  const speech: SpeechProvider={
    openRecognition(_language,callbacks) {fixture.callbacks=callbacks; return {write:audio=>fixture.buffers.push(audio),close:()=>{fixture.closed=true;}};},
    async reply({history}) {fixture.prompts.push(history[history.length-1].content); return "Fixture response";},
    async *synthesize() {yield Buffer.alloc(640,255);},
  };
  const gateway=createGateway({...config,database,enabledLanguages:["Hindi"]},speech,async (url,options)=>{
    assert.equal(String(url),"https://api.vobiz.ai/api/v1/Account/test-id/Call/");
    assert.equal(new Headers(options?.headers).get("X-Auth-Token"),"test-token");
    carrier.push(JSON.parse(String(options?.body)));
    if (uncertain) throw Error("Test transport interrupted after sending");
    return Response.json({request_uuid:randomUUID()},{status:202});
  });
  gateway.server.listen(0,"127.0.0.1");
  await once(gateway.server,"listening");
  const base="http://127.0.0.1:"+(gateway.server.address() as AddressInfo).port;
  function submit(key:string,data:unknown=input,auth="Bearer "+token) {
    return fetch(base+"/jobs",{method:"POST",headers:{authorization:auth,"content-type":"application/json","idempotency-key":key},body:JSON.stringify(data)});
  }
  function localUrl(remote:string,socket=false) {
    const u=new URL(remote);
    return (socket ? base.replace("http:","ws:") : base)+u.pathname+u.search;
  }
  function webhook(remote:string, fields:Record<string,string>={}) {
    return fetch(localUrl(remote),{method:"POST",body:new URLSearchParams({CallUUID:carrierId,...fields})});
  }
  async function get(id:string) {
    const r=await fetch(base+"/jobs/"+id,{headers:{Authorization:"Bearer "+token}});
    assert.equal(r.status,200);
    return r.json() as Promise<{status:string;duration:number;summary?:string;transcript:{speaker:string;text:string}[]}>;
  }
  return {gateway,fixture,carrier,base,submit,webhook,localUrl,get};
}
test("live gateway authenticates and validates before reserving a call",async () => {
  const g=await start();
  try {
    assert.deepEqual(await (await fetch(g.base+"/health")).json(),{ok:true});
    assert.equal((await g.submit(randomUUID(),input,"Bearer invalid")).status,401);
    assert.equal((await g.submit("invalid")).status,400);
    assert.equal((await g.submit(randomUUID(),{...input,phone:input.phone+"<"+input.phone})).status,422);
    assert.equal((await g.submit(randomUUID(),{...input,language:"English"})).status,422);
    assert.equal(g.carrier.length,0);
    const key=randomUUID();
    const [a,b]=await Promise.all([g.submit(key),g.submit(key)]);
    assert.equal(a.status,202); assert.deepEqual(await a.json(),await b.json());
    assert.equal(g.carrier.length,1);
    assert.equal(g.carrier[0].to,input.phone);
    assert.equal((await g.submit(key,{...input,contactName:"Other"})).status,409);
    assert.equal((await g.submit(randomUUID())).status,429);
    assert.equal((await g.webhook(g.carrier[0].answer_url.replace(/cap=.*/,"cap=invalid"))).status,404);
    await g.webhook(g.carrier[0].ring_url);
    assert.equal((await g.webhook(g.carrier[0].ring_url,{CallUUID:randomUUID()})).status,403);
  } finally {await g.gateway.close();}
});
test("ambiguous carrier acceptance retains idempotency across gateway restarts",async () => {
  const dir=await mkdtemp(join(tmpdir(),"taalpost-gateway-"));
  const file=join(dir,"gateway.sqlite");
  const key=randomUUID();
  try {
    const first=await start(file,true);
    let id:string;
    try {
      id=(await (await first.submit(key)).json()).id;
      assert.equal(first.carrier.length,1);
      assert.equal((await first.get(id)).status,"queued");
    } finally {await first.gateway.close();}
    const second=await start(file);
    try {
      assert.equal((await (await second.submit(key)).json()).id,id);
      assert.equal(second.carrier.length,0);
      assert.match((await second.get(id)).summary || "",/confirmation/);
    } finally {await second.gateway.close();}
  } finally {await rm(dir,{recursive:true,force:true});}
});
test("carrier callbacks and bidirectional 8 kHz audio preserve the confirmed transcript",async () => {
  const g=await start();
  try {
    const {id}=await (await g.submit(randomUUID())).json();
    const call=g.carrier[0];
    await g.webhook(call.ring_url);
    assert.equal((await g.get(id)).status,"ringing");
    const answer=await g.webhook(call.answer_url);
    assert.equal(answer.status,200);
    const xml=await answer.text();
    assert.match(xml,/audio\/x-mulaw;rate=8000/);
    const target=xml.match(/<Stream[^>]*>([^<]+)<\/Stream>/)?.[1];
    assert.ok(target);
    const ws=new WebSocket(g.localUrl(target,true));
    const messages:Record<string,unknown>[]=[];
    ws.on("message",v=>messages.push(JSON.parse(v.toString())));
    async function waitFor(event:string,after=0) {
      for(let i=0;i<100;i++) {
        const found=messages.slice(after).find(obj=>obj.event===event);
        if(found)return found;
        await new Promise(resolve=>setTimeout(resolve,10));
      }
      throw Error("Missing event: "+event);
    }
    await once(ws,"open");
    const streamId=randomUUID();
    ws.send(JSON.stringify({event:"start",start:{streamId,callId:carrierId,mediaFormat:{encoding:"audio/x-mulaw",sampleRate:8000}}}));
    const firstCheckpoint=await waitFor("checkpoint");
    const playback=messages.find(x=>x.event==="playAudio")!;
    assert.equal(playback.streamId,streamId);
    assert.deepEqual(playback.media,{sampleRate:8000,contentType:"audio/x-mulaw",payload:Buffer.alloc(320,255).toString("base64")});
    ws.send(JSON.stringify({event:"playedStream",name:firstCheckpoint.name}));
    ws.send(JSON.stringify({event:"media",streamId,media:{track:"inbound",payload:Buffer.from([4,5,6]).toString("base64")}}));
    for(let i=0;!g.fixture.buffers.length && i<100;i++) await new Promise(resolve=>setTimeout(resolve,10));
    assert.deepEqual(g.fixture.buffers[0],Buffer.from([4,5,6]));
    let index=messages.length;
    g.fixture.callbacks!.onTranscript("Please send me the time.");
    const interrupted=await waitFor("checkpoint",index);
    index=messages.length;
    g.fixture.callbacks!.onSpeechStart();
    await waitFor("clearAudio",index);
    ws.send(JSON.stringify({event:"playedStream",name:interrupted.name}));
    assert.deepEqual(g.fixture.prompts,["Please send me the time."]);
    await g.webhook(call.ring_url);
    assert.equal((await g.get(id)).status,"connected");
    await g.webhook(call.hangup_url,{Duration:"24",HangupCause:"NORMAL_CLEARING"});
    const result=await g.get(id);
    assert.equal(result.status,"completed");assert.equal(result.duration,24);
    assert.deepEqual(result.transcript.map(t=>t.speaker),["Agent","Contact"]);
    await g.webhook(call.ring_url);
    assert.equal((await g.get(id)).status,"completed");
    assert.match(await (await g.webhook(call.answer_url)).text(),/<Response><Hangup\/><\/Response>/);
    ws.terminate();
  } finally {await g.gateway.close();}
});
test("ringing calls report busy and unanswered carrier outcomes",async () => {
  const g=await start();
  try {
    for(const [cause,status] of [["USER_BUSY","busy"],["NO_ANSWER","no-answer"]]) {
      const {id}=await (await g.submit(randomUUID())).json();
      const call=g.carrier[g.carrier.length-1];
      await g.webhook(call.hangup_url,{HangupCause:cause,Duration:"0"});
      assert.equal((await g.get(id)).status,status);
      assert.equal((await g.get(id)).duration,0);
    }
  } finally {await g.gateway.close();}
});
test("a failed media leg holds its channel until the carrier confirms hangup",async () => {
  const g=await start();
  try {
    const {id}=await (await g.submit(randomUUID())).json();
    const {answer_url,hangup_url}=g.carrier[0];
    const missingId=await fetch(g.localUrl(answer_url),{method:"POST",body:new URLSearchParams()});
    assert.equal(missingId.status,403);
    const xml=await (await g.webhook(answer_url)).text();
    const target=xml.match(/<Stream[^>]*>([^<]+)<\/Stream>/)?.[1];
    assert.ok(target);
    const ws=new WebSocket(g.localUrl(target,true));
    await once(ws,"open");
    const closed=once(ws,"close");
    ws.send(JSON.stringify({event:"start",start:{streamId:randomUUID(),callId:carrierId,mediaFormat:{encoding:"audio/x-l16",sampleRate:16000}}}));
    await closed;
    assert.equal((await g.get(id)).status,"failed");
    assert.equal((await g.submit(randomUUID())).status,429);
    await g.webhook(hangup_url,{Duration:"3",HangupCause:"NORMAL_CLEARING"});
    const result=await g.get(id);
    assert.equal(result.status,"failed");
    assert.equal(result.duration,3);
    assert.equal((await g.submit(randomUUID())).status,202);
  } finally {await g.gateway.close();}
});
