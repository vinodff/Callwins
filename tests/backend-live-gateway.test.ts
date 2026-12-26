import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { WebSocket } from "ws";
import type { Language } from "../lib/types";
import type { CallFollowupRequest, RunCallFollowup } from "../lib-live/call-followup";
import { createGateway } from "../lib-live/gateway";
import type { RecognitionCallbacks, SpeechProvider } from "../lib-live/speech";

const token="test-only-credential-for-local-http-fixtures";
const carrierId=randomUUID();
const input={phone:"+12025550122",contactName:"Demo contact",agentId:randomUUID(),language:"Hindi",brief:"Ask whether they would like to book an appointment."};
const config={token,origin:"https://gateway.example.test",from:"+12025550121",authId:"test-id",authToken:"test-token",maxCalls:1};
interface CarrierRequest { answer_url:string; ring_url:string; hangup_url:string; to:string; from:string }
const secondCaller="+919000000012";
const review={summary:"The contact asked for the appointment time.",nextStep:"Confirm a time.",outcome:"callback" as const};
const property={name:"Example Heights",location:"Kompally",priceGuide:"From ₹75 lakh",details:"2 BHK homes",visitNotes:"Sales team confirms visit times"};
const propertyReview={...review,property:{callbackTime:"Saturday morning"}};
async function start(database=":memory:", uncertain=false, inventory?:()=>Response | Promise<Response>, runFollowup?:RunCallFollowup) {
  const carrier:CarrierRequest[]=[];
  const fixture:{callbacks?:RecognitionCallbacks;buffers:Buffer[];closed:boolean;prompts:string[];spoken:string[];recognitionLanguages:Language[];speechLanguages:Language[];context?:Parameters<SpeechProvider["reply"]>[0]["context"];replies?:ReadonlyMap<string,string>;reviews:number}={buffers:[],closed:false,prompts:[],spoken:[],recognitionLanguages:[],speechLanguages:[],reviews:0};
  const speech: SpeechProvider={
    openRecognition(language,callbacks) {fixture.recognitionLanguages.push(language);fixture.callbacks=callbacks; return {write:audio=>fixture.buffers.push(audio),close:()=>{fixture.closed=true;}};},
    async reply({history,context}) {
      const prompt=history.at(-1)!.content;
      fixture.prompts.push(prompt);
      fixture.context=context;
      return fixture.replies?.get(prompt) ?? "Fixture response";
    },
    async *synthesize(text,language) {fixture.spoken.push(text);fixture.speechLanguages.push(language);yield Buffer.alloc(640,255);},
    async review(turns,context) {
      fixture.reviews++;
      assert.equal(turns.at(-1)?.text,"Please send me the time.");
      return context?.property ? propertyReview : review;
    },
  };
  const gateway=createGateway({...config,database,enabledLanguages:["Telugu","Hindi"],runFollowup},speech,async (url,options)=>{
    const address=new URL(String(url));
    if (address.pathname.endsWith("/numbers")) {
      assert.equal(address.searchParams.get("include_subaccounts"),"false");
      assert.equal(new Headers(options?.headers).get("X-Auth-Token"),"test-token");
      if (inventory) return inventory();
      const first=address.searchParams.get("page")==="1";
      return Response.json({page:first?1:2,per_page:1,total:2,items:[first
        ? {phone_number:"+919000000011",status:"active",capabilities:{voice:true},outbound_enabled:false}
        : {phone_number:secondCaller.slice(1),status:"active",capabilities:{voice:true}}]});
    }
    assert.equal(String(url),"https://api.vobiz.ai/api/v1/Account/test-id/Call/");
    assert.equal(new Headers(options?.headers).get("X-Auth-Token"),"test-token");
    carrier.push(JSON.parse(String(options?.body)));
    if (uncertain) throw Error("Test transport interrupted after sending");
    return Response.json({request_uuid:randomUUID()},{status:202});
  });
  gateway.server.listen(0,"127.0.0.1");
  await once(gateway.server,"listening");
  const base="http://127.0.0.1:"+(gateway.server.address() as AddressInfo).port;
  function submit(key:string,data:unknown=input,auth="Bearer "+token,route="/jobs") {
    return fetch(base+route,{method:"POST",headers:{authorization:auth,"content-type":"application/json","idempotency-key":key},body:JSON.stringify(data)});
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
test("product audio keeps room tone outbound, handles a split thanks and hangs up after one played goodbye",async()=>{
  const g=await start();
  try {
    const product={language:"Telugu",name:"Sample",answers:{overview:"Approved overview."}};
    const payload={...input,language:"Telugu",product,roomTone:true};
    assert.equal((await g.submit(randomUUID(),{...payload,product:{}})).status,422);
    assert.equal((await g.submit(randomUUID(),{...payload,roomTone:"yes"})).status,422);
    assert.equal((await g.submit(randomUUID(),{...payload,property})).status,422);
    assert.equal((await g.submit(randomUUID(),payload)).status,202);
    const xml=await (await g.webhook(g.carrier[0].answer_url)).text();
    const target=xml.match(/<Stream[^>]*>([^<]+)/)?.[1];
    assert.ok(target);
    const ws=new WebSocket(g.localUrl(target,true));
    await once(ws,"open");
    const frames:{event:string;name:string;media?:{payload:string}}[]=[];
    ws.on("message",raw=>frames.push(JSON.parse(raw.toString())));
    const waitForFrames=async(count:number)=>{
      const deadline=Date.now()+2500;
      while(frames.length<count && Date.now()<deadline) await new Promise(resolve=>setTimeout(resolve,10));
      assert.ok(frames.length>=count);
    };
    ws.send(JSON.stringify({event:"start",start:{streamId:randomUUID(),callId:carrierId,mediaFormat:{encoding:"audio/x-mulaw",sampleRate:8000}}}));
    await waitForFrames(5);
    const checkpoint=frames.find(f=>f.event==="checkpoint")!;
    const outgoing=Buffer.from(frames.at(-1)!.media!.payload,"base64");
    assert.equal(outgoing.length,320);
    assert.ok(outgoing.some(v=>v!==255));
    assert.match(g.fixture.spoken[0],/Sample ఏఐ/);
    const callbacks=g.fixture.callbacks!;
    callbacks.onSpeechStart();
    callbacks.onSpeechEnd?.();
    callbacks.onTranscript("యార్.");
    callbacks.onTranscript("హలో.");
    assert.deepEqual(g.fixture.prompts,[]);
    assert.equal(g.fixture.spoken.length,1);
    ws.send(JSON.stringify({event:"playedStream",name:checkpoint.name}));
    ws.send(JSON.stringify({event:"media",media:{payload:"////"}}));
    await new Promise(resolve=>setTimeout(resolve,70));
    assert.equal(g.fixture.buffers.length,1);
    callbacks.onTranscript("ఆ.");
    callbacks.onTranscript("అ.");
    assert.deepEqual(g.fixture.prompts,[]);
    callbacks.onTranscript("డౌన్లోడ్ ఎలా?");
    await waitForFrames(frames.length+3);
    const context=g.fixture.context;
    assert.ok(context && "product" in context);
    assert.deepEqual(context.product,product);
    assert.equal(context.knowledge?.unavailable,true);
    callbacks.onSpeechStart();
    callbacks.onSpeechEnd?.();
    callbacks.onTranscript("హ్మ్");
    assert.equal(g.fixture.prompts.length,1);
    assert.ok(!frames.some(f=>f.event==="clearAudio"));
    callbacks.onSpeechStart();
    callbacks.onTranscript("విండోస్");
    await waitForFrames(frames.length+3);
    assert.ok(frames.some(f=>f.event==="clearAudio"));
    assert.equal(g.fixture.prompts.at(-1),"విండోస్");
    callbacks.onTranscript("Thank you.");
    callbacks.onSpeechStart();
    callbacks.onSpeechEnd?.();
    callbacks.onTranscript("ఒక్క నిమిషం, ప్రైస్ ఎంత?");
    await new Promise(resolve=>setTimeout(resolve,720));
    assert.match(g.fixture.spoken.at(-1)!,/ధర ఇంకా కన్ఫర్మ్ కాలేదండి/);
    assert.ok(!g.fixture.spoken.some(line=>line.includes("బై")));
    const beforeClosing=frames.length;
    callbacks.onTranscript("ఓకే ఓకే నైస్ థ్యాంక్ యూ అండి.");
    const deadline=Date.now()+2500;
    const closingCheckpoint=()=>frames.slice(beforeClosing).find(f=>f.event==="checkpoint");
    while(!closingCheckpoint() && Date.now()<deadline) await new Promise(resolve=>setTimeout(resolve,20));
    assert.match(g.fixture.spoken.at(-1)!,/వెల్.*బై/);
    const bye=closingCheckpoint();
    assert.ok(bye);
    assert.ok(!frames.some(f=>f.event==="stop"));
    callbacks.onTranscript("అదేనండి, థ్యాంక్ యూ అండి, థ్యాంక్ యూ చెప్పినందుకు.");
    callbacks.onTranscript("పడుకోండి, పడుకోండి.");
    // The protected price never reaches the model without an approval store.
    assert.deepEqual(g.fixture.prompts,["డౌన్లోడ్ ఎలా?","విండోస్"]);
    assert.equal(g.fixture.spoken.filter(line=>line.includes("బై")).length,1);
    const ended=once(ws,"close");
    ws.send(JSON.stringify({event:"playedStream",name:bye.name}));
    await ended;
    assert.equal(frames.filter(f=>f.event==="stop").length,1);
    assert.deepEqual(g.fixture.buffers,[Buffer.from([255,255,255])]);
  } finally {await g.gateway.close();}
});
test("a meaningful interruption gets the AI identity once, stale playback cannot confirm it and a refusal ends the call",async()=>{
  const g=await start();
  try {
    const product={language:"Telugu",name:"Sample",callReason:"ప్రాక్టీస్ గురించి కాల్ చేశా.",answers:{overview:"Overview"}};
    assert.equal((await g.submit(randomUUID(),{...input,language:"Telugu",product})).status,202);
    const xml=await (await g.webhook(g.carrier[0].answer_url)).text();
    const ws=new WebSocket(g.localUrl(xml.match(/<Stream[^>]*>([^<]+)/)![1],true));
    await once(ws,"open");
    const checkpoints:string[]=[];
    const play=(n:number)=>ws.send(JSON.stringify({event:"playedStream",name:checkpoints[n-1]}));
    const confirm=async(n:number)=>{
      const count=g.fixture.buffers.length;
      play(n);
      // Consume one more frame on this socket before injecting the next transcript.
      ws.send(JSON.stringify({event:"media",media:{payload:"////"}}));
      const deadline=Date.now()+2000;
      while(g.fixture.buffers.length===count && Date.now()<deadline) await new Promise(resolve=>setTimeout(resolve,10));
      assert.equal(g.fixture.buffers.length,count+1);
    };
    ws.on("message",raw=>{
      const event=JSON.parse(raw.toString());
      if (event.event==="checkpoint") checkpoints.push(event.name);
    });
    const waitFor=async(n:number)=>{
      const deadline=Date.now()+2000;
      while(checkpoints.length<n && Date.now()<deadline) await new Promise(resolve=>setTimeout(resolve,10));
      assert.equal(checkpoints.length,n);
    };
    ws.send(JSON.stringify({event:"start",start:{streamId:randomUUID(),callId:carrierId,mediaFormat:{encoding:"audio/x-mulaw",sampleRate:8000}}}));
    await waitFor(1);
    assert.match(g.fixture.spoken[0],/Sample ఏఐ.*ప్రాక్టీస్.*మాట్లాడొచ్చా/);
    const recognition=g.fixture.callbacks!;
    recognition.onSpeechStart();
    recognition.onTranscript("ప్రైస్ ఎంత?");
    await waitFor(2);
    assert.match(g.fixture.spoken[1],/^నేను Sample ఏఐ.*ధర ఇంకా కన్ఫర్మ్ కాలేదండి/);
    await confirm(1);
    recognition.onTranscript("వెబ్సైట్ ఏంటి?");
    await waitFor(3);
    assert.match(g.fixture.spoken[2],/^నేను Sample ఏఐ.*Fixture response/);
    await confirm(3);
    recognition.onTranscript("డౌన్లోడ్ ఎలా?");
    await waitFor(4);
    assert.equal(g.fixture.spoken[3],"Fixture response");
    recognition.onTranscript("కాల్ చేయొద్దు");
    await waitFor(5);
    assert.equal(g.fixture.spoken[4],"సరేనండి, థాంక్స్.");
    const ended=once(ws,"close");
    play(5);
    await ended;
  } finally {await g.gateway.close();}
});
test("property jobs authenticate, deduplicate and use the saved project during the call",async()=>{
  const g=await start();
  try {
    const key=randomUUID();
    const payload={...input,property};
    const route="/jobs/property";
    const auth="Bearer "+token;
    assert.equal((await g.submit(key,payload,"Bearer wrong",route)).status,401);
    assert.equal((await g.submit(key,payload)).status,422);
    assert.equal((await g.submit(key,{...input,property:{...property,location:""}},auth,route)).status,422);
    assert.equal(g.carrier.length,0);
    const accepted=await g.submit(key,payload,auth,route);
    assert.equal(accepted.status,202);
    const {id}=await accepted.json();
    assert.deepEqual(await (await g.submit(key,payload,auth,route)).json(),{id});
    assert.equal((await g.submit(key,{...input,property:{...property,name:"Another project"}},auth,route)).status,409);
    assert.equal(g.carrier.length,1);
    const call=g.carrier[0];
    const xml=await (await g.webhook(call.answer_url)).text();
    const target=xml.match(/<Stream[^>]*>([^<]+)<\/Stream>/)?.[1];
    assert.ok(target);
    const ws=new WebSocket(g.localUrl(target,true));
    await once(ws,"open");
    const initialAudio=once(ws,"message");
    ws.send(JSON.stringify({event:"start",start:{streamId:randomUUID(),callId:carrierId,mediaFormat:{encoding:"audio/x-mulaw",sampleRate:8000}}}));
    await initialAudio;
    assert.match(g.fixture.spoken[0],/Example Heights/);
    assert.doesNotMatch(g.fixture.spoken[0],/Demo contact/);
    g.fixture.callbacks!.onTranscript("Please send me the time.");
    assert.deepEqual(g.fixture.context,{property,recipientName:"Demo contact"});
    await g.webhook(call.hangup_url,{Duration:"24",HangupCause:"NORMAL_CLEARING"});
    assert.equal((await g.get(id)).status,"completed");
    assert.deepEqual(await (await fetch(g.base+`/jobs/${id}/review`,{method:"POST",headers:{Authorization:auth}})).json(),{review:propertyReview});
  } finally {await g.gateway.close();}
});
test("an overlapping request returns the accepted receipt despite a changed number list",async ()=>{
  const firstLookup=Promise.withResolvers<void>();
  const staleLookup=Promise.withResolvers<Response>();
  let inventoryRequests=0;
  const g=await start(":memory:",false,()=>{
    if (++inventoryRequests===1) {
      firstLookup.resolve();
      return staleLookup.promise;
    }
    return Response.json({items:[{e164:secondCaller,status:"active",capabilities:{voice:true}}]});
  });
  try {
    const key=randomUUID();
    const payload={...input,callerId:secondCaller};
    const staleRequest=g.submit(key,payload);
    await firstLookup.promise;
    const accepted=await g.submit(key,payload);
    assert.equal(accepted.status,202);
    staleLookup.resolve(Response.json({items:[]}));
    const second=await staleRequest;
    assert.equal(second.status,202);
    assert.deepEqual(await second.json(),await accepted.json());
    assert.equal(g.carrier.length,1);
  } finally {staleLookup.resolve(Response.json({items:[]}));await g.gateway.close();}
});
test("caller IDs come from owned active voice numbers and are checked before dialing",async () => {
  const g=await start();
  try {
    assert.equal((await fetch(g.base+"/caller-ids")).status,401);
    const list=await fetch(g.base+"/caller-ids",{headers:{Authorization:"Bearer "+token}});
    assert.equal(list.status,200);
    assert.deepEqual(await list.json(),{callerIds:[secondCaller]});
    assert.equal((await g.submit(randomUUID(),{...input,callerId:"+919000000011"})).status,422);
    assert.equal(g.carrier.length,0);
    const key=randomUUID();
    const payload={...input,callerId:secondCaller};
    const [first,retry]=await Promise.all([g.submit(key,payload),g.submit(key,payload)]);
    assert.equal(first.status,202);
    assert.deepEqual(await first.json(),await retry.json());
    assert.equal(g.carrier.length,1);
    assert.equal(g.carrier[0].from,secondCaller);
    assert.equal((await g.submit(key,{...input,callerId:config.from})).status,409);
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
    const endpoint=g.base+`/jobs/${id}/review`;
    assert.equal((await fetch(endpoint,{method:"POST"})).status,401);
    const options={method:"POST",headers:{Authorization:"Bearer "+token}};
    const notes=await Promise.all([fetch(endpoint,options),fetch(endpoint,options)]);
    for (const note of notes) {assert.equal(note.status,200);assert.deepEqual(await note.json(),{review});}
    assert.equal(g.fixture.reviews,1);
    await g.webhook(call.ring_url);
    assert.equal((await g.get(id)).status,"completed");
    assert.match(await (await g.webhook(call.answer_url)).text(),/<Response><Hangup\/><\/Response>/);
    ws.terminate();
  } finally {await g.gateway.close();}
});
test("the gateway runs a follow-up only after its own confirmation prompt plays", {timeout:10_000},async () => {
  const seen:CallFollowupRequest[]=[];
  const g=await start(":memory:",false,undefined,async request=>{
    seen.push(request);
    return {status:"accepted"};
  });
  try {
    const callInput={...input,followup:{token:"fixture.signature",whatsapp:true,visits:false}};
    assert.equal((await g.submit(randomUUID(),callInput)).status,422);
    const queued=await g.submit(randomUUID(),callInput,undefined,"/jobs/actions");
    assert.equal(queued.status,202);
    const xml=await (await g.webhook(g.carrier[0].answer_url)).text();
    const target=xml.match(/<Stream[^>]*>([^<]+)<\/Stream>/)?.[1];
    assert.ok(target);
    const ws=new WebSocket(g.localUrl(target,true));
    const events:{event:string;name:string}[]=[];
    ws.on("message",raw=>events.push(JSON.parse(raw.toString())));
    const waitForCheckpoint=async()=>{
      for(let i=0;i<100;i++){
        const event=events.find(event=>event.event==="checkpoint");
        if(event){events.length=0;return event.name;}
        await new Promise(resolve=>setTimeout(resolve,20));
      }
      throw Error("No playback checkpoint");
    };
    const acknowledge=async(name:string)=>{
      const pong=once(ws,"pong",{signal:AbortSignal.timeout(1_000)});
      ws.send(JSON.stringify({event:"playedStream",name}));
      ws.ping();
      await pong;
    };
    await once(ws,"open");
    ws.send(JSON.stringify({event:"start",start:{streamId:randomUUID(),callId:carrierId,mediaFormat:{encoding:"audio/x-mulaw",sampleRate:8000}}}));
    await acknowledge(await waitForCheckpoint());
    const recognition=g.fixture.callbacks!;
    recognition.onTranscript("WhatsApp me");
    const interrupted=await waitForCheckpoint();
    recognition.onSpeechStart();
    await acknowledge(interrupted);
    recognition.onTranscript("Yes, please");
    await acknowledge(await waitForCheckpoint());
    assert.equal(seen.length,0);
    recognition.onTranscript("WhatsApp me");
    await acknowledge(await waitForCheckpoint());
    recognition.onTranscript("Yes please");
    await acknowledge(await waitForCheckpoint());
    assert.equal(seen.length,1);
    assert.equal(seen[0].action,"whatsapp.send");
    assert.equal(seen[0].token,callInput.followup.token);
    assert.doesNotMatch(g.fixture.spoken.at(-1)!,/delivered/i);
    ws.terminate();
  } finally {await g.gateway.close();}
});

test("a clear refusal plays one goodbye, saves the caller's request and ends the carrier stream", {timeout:10000},async () => {
  const g=await start();
  try {
    const {id}=await (await g.submit(randomUUID())).json();
    const call=g.carrier[0];
    const xml=await (await g.webhook(call.answer_url)).text();
    assert.match(xml,/<\/Stream><Hangup\/><\/Response>/);
    const target=xml.match(/<Stream[^>]*>([^<]+)<\/Stream>/)?.[1];
    assert.ok(target);
    const ws=new WebSocket(g.localUrl(target,true));
    await once(ws,"open");
    const closed=once(ws,"close");
    const refusal="मुझे दोबारा फ़ोन मत करना।";
    let checkpoints=0, stops=0;
    ws.on("message",raw=>{
      const event=JSON.parse(raw.toString());
      if (event.event==="stop") stops++;
      if (event.event!=="checkpoint") return;
      ws.send(JSON.stringify({event:"playedStream",name:event.name}));
      if (++checkpoints===1) {
        g.fixture.callbacks!.onTranscript(refusal);
        // A buffered recognition result after the refusal cannot start a new pitch.
        g.fixture.callbacks!.onSpeechStart();
        g.fixture.callbacks!.onTranscript("Can you tell me more?");
      }
    });
    ws.send(JSON.stringify({event:"start",start:{streamId:randomUUID(),callId:carrierId,mediaFormat:{encoding:"audio/x-mulaw",sampleRate:8000}}}));
    await closed;
    assert.equal(checkpoints,2);
    assert.equal(stops,1);
    assert.deepEqual(g.fixture.prompts,[]);
    assert.equal(g.fixture.closed,true);
    assert.match(await (await g.webhook(call.answer_url)).text(),/^<Response><Hangup\/><\/Response>$/);
    const result=await g.get(id);
    assert.deepEqual(result.transcript.slice(-2),[{speaker:"Contact",text:refusal},{speaker:"Agent",text:"ठीक है, शुक्रिया।"}]);
  } finally {await g.gateway.close();}
});
test("a Telugu then Hindi call clears an interrupted reply and recovers when no words were recognized", {timeout:12000},async () => {
  const cases=[
    {language:"Telugu",opening:/ఏఐ అసిస్టెంట్/,repeat:"సరిగ్గా వినిపించలేదు అండి. ఒకసారి మళ్లీ చెప్తారా?",
      turns:[
        ["రేటు కొంచెం ఎక్కువే అండి.","అర్థమైంది అండి. మీరు ఎంత బడ్జెట్‌లో చూస్తున్నారు?"],
        ["ఇవాళ స్టాక్ ఉందా?","స్టాక్ సంగతి నా దగ్గర లేదు అండి. షాప్‌లో వాళ్లను అడిగి చెప్పమంటారా?"],
        ["ఇప్పుడు కుదరదు, రేపు ఆరు గంటలకు కాల్ చేయండి.","సరే అండి. రేపు ఆరు గంటలు అని నోట్ చేసుకుంటాను."],
      ],refusal:"నాకు వద్దండి.",goodbye:"సరేనండి, థాంక్స్."},
    {language:"Hindi",opening:/एआई असिस्टेंट/,repeat:"मुझे ठीक से सुनाई नहीं दिया। फिर से कहेंगे?",
      turns:[
        ["रेट थोड़ा ज़्यादा लग रहा है।","समझ में आया। कितना बजट सोचा है आपने?"],
        ["क्या आज स्टॉक है?","मेरे पास स्टॉक की जानकारी नहीं है। क्या आप दुकान की टीम से बात करना चाहेंगे?"],
        ["अभी समय नहीं है। कल छह बजे कॉल करना।","ठीक है, कल छह बजे। मैं टीम के लिए नोट कर लेता हूँ।"],
      ],refusal:"नहीं चाहिए।",goodbye:"ठीक है, शुक्रिया।"},
  ] as const;
  for (const example of cases) {
    const g=await start();
    try {
      g.fixture.replies=new Map<string,string>(example.turns);
      const {id}=await (await g.submit(randomUUID(),{...input,language:example.language})).json();
      const call=g.carrier[0];
      const xml=await (await g.webhook(call.answer_url)).text();
      const target=xml.match(/<Stream[^>]*>([^<]+)<\/Stream>/)?.[1];
      assert.ok(target);
      const ws=new WebSocket(g.localUrl(target,true));
      const messages:{event:string;name?:string}[]=[];
      ws.on("message",raw=>messages.push(JSON.parse(raw.toString())));
      async function nextEvent(event:string, from:number) {
        for (let attempt=0;attempt<300;attempt++) {
          const next=messages.slice(from).find(message=>message.event===event);
          if (next) return next;
          await new Promise(resolve=>setTimeout(resolve,10));
        }
        throw Error(`No ${event} on the ${example.language} call`);
      }
      const played=(name:string|undefined)=>ws.send(JSON.stringify({event:"playedStream",name}));
      async function confirmPlayback(name:string|undefined) {
        const pong=once(ws,"pong",{signal:AbortSignal.timeout(3000)});
        played(name);
        ws.ping();
        await pong;
      }
      await once(ws,"open");
      const closed=once(ws,"close");
      ws.send(JSON.stringify({event:"start",start:{streamId:randomUUID(),callId:carrierId,mediaFormat:{encoding:"audio/x-mulaw",sampleRate:8000}}}));
      await confirmPlayback((await nextEvent("checkpoint",0)).name);
      assert.match(g.fixture.spoken[0],example.opening);
      const recognition=g.fixture.callbacks!;
      let from=messages.length;
      recognition.onTranscript(example.turns[0][0]);
      const interrupted=await nextEvent("checkpoint",from);
      assert.equal(g.fixture.spoken.at(-1),example.turns[0][1]);
      from=messages.length;
      recognition.onSpeechStart();
      await nextEvent("clearAudio",from);
      played(interrupted.name);
      const endedAt=performance.now();
      recognition.onSpeechEnd!();
      await confirmPlayback((await nextEvent("checkpoint",from)).name);
      assert.ok(performance.now()-endedAt>=1400);
      assert.equal(g.fixture.spoken.at(-1),example.repeat);
      assert.equal(g.fixture.prompts.length,1);

      for (const [question,expected] of example.turns.slice(1)) {
        from=messages.length;
        recognition.onTranscript(question);
        await confirmPlayback((await nextEvent("checkpoint",from)).name);
        assert.equal(g.fixture.spoken.at(-1),expected);
      }
      from=messages.length;
      recognition.onTranscript(example.refusal);
      played((await nextEvent("checkpoint",from)).name);
      await closed;
      assert.deepEqual(g.fixture.prompts,example.turns.map(([question])=>question));
      assert.equal(messages.filter(message=>message.event==="stop").length,1);
      assert.equal(g.fixture.spoken.at(-1),example.goodbye);
      assert.equal((await g.get(id)).transcript.some(turn=>turn.text===example.turns[0][1]),false);
    } finally {await g.gateway.close();}
  }
});
test("a caller can switch from Hindi to Telugu and still end the call in either language",async () => {
  const g=await start();
  try {
    const {id}=await (await g.submit(randomUUID())).json();
    const xml=await (await g.webhook(g.carrier[0].answer_url)).text();
    const target=xml.match(/<Stream[^>]*>([^<]+)<\/Stream>/)?.[1];
    assert.ok(target);
    const ws=new WebSocket(g.localUrl(target,true));
    const callerRequest="मुझे हिंदी नहीं आती है, मुझे केवल तेलुगु आती है।";
    const pricingQuestion="इसके दाम क्या हैं?";
    const secondRequest="हिंदी में बात करें। "+pricingQuestion;
    const refusal="మళ్లీ కాల్ చేయకండి. తెలుగులో మాట్లాడండి.";
    const pricingReply="टीम आपको सही दाम बता सकती है।";
    g.fixture.replies=new Map([[pricingQuestion,pricingReply]]);
    let hindi:RecognitionCallbacks|undefined;
    ws.on("message",raw=>{
      const event=JSON.parse(raw.toString());
      if (event.event!=="checkpoint") return;
      ws.send(JSON.stringify({event:"playedStream",name:event.name}));
      ws.ping();
    });
    ws.on("pong",()=>{
      if (g.fixture.spoken.length===1) {
        hindi=g.fixture.callbacks;
        hindi!.onTranscript(callerRequest);
      } else if (g.fixture.spoken.length===2) {
        hindi!.onError(new Error("Old recognition stream closed"));
        hindi!.onTranscript("Stale transcription");
        g.fixture.callbacks!.onTranscript(secondRequest);
      } else if (g.fixture.spoken.length===3) {
        g.fixture.callbacks!.onTranscript(refusal);
      }
    });
    await once(ws,"open");
    const closed=once(ws,"close",{signal:AbortSignal.timeout(3000)});
    ws.send(JSON.stringify({event:"start",start:{streamId:randomUUID(),callId:carrierId,mediaFormat:{encoding:"audio/x-mulaw",sampleRate:8000}}}));
    await closed;
    const call=await g.get(id);
    assert.deepEqual(g.fixture.recognitionLanguages,["Hindi","Telugu","Hindi"]);
    assert.deepEqual(g.fixture.speechLanguages,["Hindi","Telugu","Hindi","Hindi"]);
    assert.match(g.fixture.spoken[1],/తెలుగులో మాట్లాడదాం/);
    assert.equal(g.fixture.spoken[2],pricingReply);
    assert.equal(g.fixture.spoken[3],"ठीक है, शुक्रिया।");
    assert.deepEqual(call.transcript.filter(turn=>turn.speaker==="Contact").map(turn=>turn.text),[callerRequest,secondRequest,refusal]);
    assert.deepEqual(g.fixture.prompts,[pricingQuestion]);
  } finally {await g.gateway.close();}
});

test("a second unclear utterance ends the call after a localized goodbye",async () => {
  const g=await start();
  try {
    await g.submit(randomUUID(),{...input,language:"Telugu"});
    const xml=await (await g.webhook(g.carrier[0].answer_url)).text();
    const target=xml.match(/wss:\/\/[^<]+/)![0].replaceAll("&amp;","&");
    const ws=new WebSocket(g.localUrl(target,true));
    await once(ws,"open");
    const done=once(ws,"close",{signal:AbortSignal.timeout(10000)});
    ws.on("message",raw=>{
      const event=JSON.parse(raw.toString());
      if(event.event==="checkpoint") {
        ws.send(JSON.stringify({event:"playedStream",name:event.name}));
        if(g.fixture.spoken.length<3) {
          ws.once("pong",()=>{
            g.fixture.callbacks!.onSpeechStart?.();
            g.fixture.callbacks!.onSpeechEnd?.();
          });
          ws.ping();
        }
      }
    });
    ws.send(JSON.stringify({event:"start",start:{streamId:randomUUID(),callId:carrierId,mediaFormat:{encoding:"audio/x-mulaw",sampleRate:8000}}}));
    await done;
    assert.equal(g.fixture.spoken.length,3);
    assert.match(g.fixture.spoken[1],/మళ్లీ చెప్తారా/);
    assert.match(g.fixture.spoken[2],/వినిపించట్లేదండి/);
    assert.deepEqual(g.fixture.prompts,[]);
  } finally { await g.gateway.close(); }
});

test("ringing calls report busy and unanswered carrier outcomes",async () => {
  const g=await start();
  try {
    for(const [cause,status] of [["USER_BUSY","busy"],["NO_ANSWER","no-answer"]]) {
      const {id}=await (await g.submit(randomUUID())).json();
      const call=g.carrier[g.carrier.length-1];
      await g.webhook(call.hangup_url,{HangupCause:cause,Duration:"24"});
      assert.equal((await g.get(id)).status,status);
      assert.equal((await g.get(id)).duration,0);
    }
    const {id}=await (await g.submit(randomUUID())).json();
    const call=g.carrier[g.carrier.length-1];
    await g.webhook(call.answer_url);
    await g.webhook(call.hangup_url,{HangupCause:"MEDIA_TIMEOUT",Duration:"24"});
    const result=await g.get(id);
    assert.equal(result.status,"failed");
    assert.equal(result.duration,24);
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
