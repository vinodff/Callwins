import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import WebSocket from "ws";
import { emptyWorkspace, mutate } from "../lib/domain";
import type { Workspace } from "../lib/types";
import { createGateway } from "../lib-live/gateway";
import type { RecognitionCallbacks, SpeechProvider } from "../lib-live/speech";
import { readVerifiedCarrierCharge, refreshLiveCall, reviewLiveCall, submitLiveCall } from "../lib-live/workspace";

test("a workspace call reaches the real gateway, exchanges audio and saves reviewed notes", {timeout:20000}, async t=>{
  const destination="+919000000137", origin="https://gateway.example.invalid";
  const token="offline-fixture-credential-32-characters";
  const user={id:randomUUID(),email:"operator@example.invalid",name:"Operator",trustedIdentity:true};
  const overrides={
    TAALPOST_TELEPHONY_TOKEN:token, TAALPOST_TELEPHONY_URL:origin+"/jobs",
    TAALPOST_LIVE_OPERATOR_EMAILS:user.email,TAALPOST_ENABLE_LIVE_CALLS:"true",
    TAALPOST_LIVE_TEST_NUMBERS:destination,
  };
  for (const [name,value] of Object.entries(overrides)) {
    const previous=process.env[name];process.env[name]=value;
    t.after(()=>{if (previous===undefined) delete process.env[name];else process.env[name]=previous;});
  }
  let state=emptyWorkspace(user);
  mutate(state,{type:"agent.save",name:"Mira",language:"English",voice:"Trial",brief:"Confirm a viewing."});
  const update=async(transform:(workspace:Workspace)=>void|false)=>{
    const next=structuredClone(state);
    if (transform(next)!==false) state=next;
    return structuredClone(state);
  };
  let stt:RecognitionCallbacks|undefined;
  let reviewCount=0;
  const notes={summary:"The caller agreed to hear more.",nextStep:"Confirm a viewing time.",outcome:"interested"} as const;
  const speech:SpeechProvider={
    openRecognition(_language,callbacks) {
      stt=callbacks;
      return {write(audio){assert.deepEqual(audio,Buffer.from([0xff]));callbacks.onTranscript("Yes, go ahead.");},close(){}};
    },
    async reply(input) {
      assert.equal(input.history.at(-1)?.content,"Yes, go ahead.");
      return "Would tomorrow work?";
    },
    async review(transcript) {
      reviewCount++;
      assert.equal(transcript.find(turn=>turn.speaker==="Contact")?.text,"Yes, go ahead.");
      return notes;
    },
    async *synthesize() {yield Buffer.alloc(160,0xff);},
  };
  const callId=randomUUID();
  let dispatchCount=0, chargeLookups=0;let carrierRequest:{answer_url:string;hangup_url:string}|undefined;
  const gateway=createGateway({token,origin,authId:"test-auth",authToken:"test-carrier",from:"+919000000138",database:":memory:",maxCalls:1},speech,async(url,init)=>{
    assert.equal(new Headers(init?.headers).get("X-Auth-Token"),"test-carrier");
    if (String(url).endsWith("/cdr/"+callId)) {
      chargeLookups++;
      return Response.json({data:{billing_status:chargeLookups===1 ? "pending" : "completed",cost:0.38,total_cost:0.44,billsec:14,currency:"INR"}});
    }
    assert.equal(String(url),"https://api.vobiz.ai/api/v1/Account/test-auth/Call/");
    const data=JSON.parse(String(init?.body));assert.equal(data.to,destination);assert.equal(data.answer_method,"POST");
    carrierRequest=data;dispatchCount++;
    return Response.json({request_uuid:callId});
  });
  gateway.server.listen(0,"127.0.0.1");await once(gateway.server,"listening");
  t.after(()=>gateway.close());
  const {port}=gateway.server.address() as AddressInfo;
  const loopback="http://127.0.0.1:"+port;
  const local=(value:string)=>{const url=new URL(value);return loopback+url.pathname+url.search;};
  const appToGateway:typeof fetch=async(url,init)=>{
    const addr=new URL(String(url));
    assert.equal(addr.origin,origin);
    assert.match(addr.pathname,/^\/jobs(?:\/[a-f0-9-]{36}(?:\/review)?)?$/);
    assert.equal(new Headers(init?.headers).get("Authorization"),"Bearer "+token);
    return fetch(local(addr.href),init);
  };
  const command={id:randomUUID(),action:"queue",confirmed:true,agentId:state.agents[0].id,name:"Test caller",phone:destination};
  const job=await submitLiveCall(user,command,update,appToGateway);
  assert.equal(job.status,"queued");assert.ok(job.gatewayId);
  const repeated=await submitLiveCall(user,command,update,appToGateway);
  assert.equal(repeated.gatewayId,job.gatewayId);assert.equal(dispatchCount,1);
  assert.ok(carrierRequest);
  const answer=await fetch(local(carrierRequest.answer_url),{method:"POST",body:new URLSearchParams({CallUUID:callId,CallStatus:"in-progress"})});
  assert.equal(answer.status,200);
  const xml=await answer.text();assert.match(xml,/audio\/x-mulaw;rate=8000/);
  const mediaUrl=xml.match(/>(wss:\/\/[^<]+)<\/Stream>/)?.[1];assert.ok(mediaUrl);
  const ws=new WebSocket(local(mediaUrl).replace("http:","ws:"));
  t.after(()=>ws.terminate());
  await once(ws,"open");
  const streamId=randomUUID();
  let frames=0,checkpoints=0;
  const done=new Promise<void>((resolve,reject)=>{
    ws.on("error",reject);
    ws.on("message",raw=>{
      try {
        const event=JSON.parse(raw.toString());
        if (event.event==="playAudio") {frames++;assert.equal(event.media.sampleRate,8000);assert.equal(event.media.contentType,"audio/x-mulaw");}
        if (event.event==="checkpoint") {
          ws.send(JSON.stringify({event:"playedStream",name:event.name}));
          if (++checkpoints===1) {
            ws.send(JSON.stringify({event:"media",streamId,media:{track:"inbound",payload:Buffer.from([0xff]).toString("base64")}}));
          } else {
            ws.send(JSON.stringify({event:"stop",streamId}));
          }
        }
      } catch(error) {reject(error);}
    });
    ws.once("close",()=>resolve());
  });
  ws.send(JSON.stringify({event:"start",start:{streamId,callId,mediaFormat:{encoding:"audio/x-mulaw",sampleRate:8000}}}));
  await done;
  assert.ok(stt);assert.equal(frames,2);assert.equal(checkpoints,2);
  const hangup=await fetch(local(carrierRequest.hangup_url),{method:"POST",body:new URLSearchParams({CallUUID:callId,CallStatus:"completed",HangupCause:"NORMAL_CLEARING",Duration:"14"})});
  assert.equal(hangup.status,200);
  const report=await refreshLiveCall(user,{id:job.id},async()=>state,update,appToGateway);
  assert.equal(report.status,"completed");assert.equal(report.duration,14);
  assert.equal(readVerifiedCarrierCharge(user.id,report),undefined);
  const billed=await refreshLiveCall(user,{id:job.id},async()=>state,update,appToGateway);
  assert.deepEqual(readVerifiedCarrierCharge(user.id,billed),{currency:"INR",amountMinor:44,billableSeconds:14});
  assert.equal(readVerifiedCarrierCharge("other-owner",billed),undefined);
  assert.equal(readVerifiedCarrierCharge(user.id,{...billed,carrierCharge:{...billed.carrierCharge!,amountMinor:45}}),undefined);
  await refreshLiveCall(user,{id:job.id},async()=>state,update,appToGateway);
  assert.equal(chargeLookups,2);
  assert.deepEqual(report.transcript.map(turn=>turn.speaker),["Agent","Contact","Agent"]);
  assert.equal(report.transcript[2].text,"Would tomorrow work?");
  const review=()=>reviewLiveCall(user,{id:job.id},async()=>state,update,appToGateway);
  const results=await Promise.all([review(),review()]);
  assert.deepEqual(results.map(call=>call.review),[notes,notes]);
  assert.equal(reviewCount,1);
  assert.deepEqual(state.liveCalls?.[0].review,notes);
});
