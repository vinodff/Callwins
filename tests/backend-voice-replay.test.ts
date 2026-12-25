import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { EventEmitter, once } from "node:events";
import { test, type TestContext } from "node:test";
import { WebSocket } from "ws";
import { attachMedia, parseJob, type Turn } from "../lib-live/gateway-protocol";
import { createSpeechProvider, type RecognitionCallbacks, type SpeechProvider } from "../lib-live/speech";

const answers={
  overview:"ప్రాక్టీస్ చేయొచ్చు.",support:"హెల్ప్ పేజీ చూడండి.",
  mcq:"ఎమ్ సీ క్యూ టెస్ట్ ఉంది.",mcqMobile:"ఎమ్ సీ క్యూ టెస్ట్‌కి డెస్క్‌టాప్ కావాలి.",
  mobile:"ఫోన్‌లో బ్రౌజర్ ఓపెన్ చేయండి.",pricing:"వంద రూపాయలు.",
};

// Exercise the real gateway and reply selection. Only the carrier, recognition,
// synthesis and chat transport are local stand-ins. Never connect to a provider.
async function replay(t:TestContext) {
  const input=parseJob({phone:"+12025550123",contactName:"Test",agentId:randomUUID(),language:"Telugu",brief:"Help with practice.",
    product:{name:"నమూనా",spokenName:"మేరా",language:"Telugu",answers}});
  assert.ok(input);
  const transcript:Turn[]=[];
  const languages:string[]=[];
  const spoken:string[]=[];
  let stopped=false;
  let recognition:RecognitionCallbacks;
  let requests=0;
  const speech:SpeechProvider={
    ...createSpeechProvider({env:{SARVAM_API_KEY:"fixture"},fetch:async()=>{
      requests++;
      return Response.json({choices:[{message:{content:'{"topic":"clarify"}'}}]});
    }}),
    openRecognition(language,callbacks) {
      recognition=callbacks;
      languages.push(language);
      return {write(){},close(){}};
    },
    async *synthesize(text) {spoken.push(text);yield Buffer.alloc(80,255);},
  };
  const socket=Object.assign(new EventEmitter(),{
    readyState:WebSocket.OPEN,bufferedAmount:0,
    send(raw:string) {
      const event=JSON.parse(raw);
      if (event.event==="checkpoint") socket.emit("checkpoint",event.name);
      if (event.event==="stop") stopped=true;
    },
    close() {socket.emit("close");},
  });
  const receive=(event:object)=>socket.emit("message",Buffer.from(JSON.stringify(event)),false);
  const carrier=randomUUID();
  let failed=false;
  attachMedia(socket as unknown as WebSocket,{id:randomUUID(),carrier,input:JSON.stringify(input),status:"connected",
    transcript:"[]",duration:0,summary:"",fingerprint:"test",created:0,connected:0},speech,
    turn=>transcript.push(turn),()=>{failed=true;},undefined,["Telugu","Hindi"]);
  t.after(()=>{receive({event:"stop"});assert.equal(failed,false);});
  function say(text:string) {
    recognition.onSpeechStart();
    recognition.onSpeechEnd?.();
    recognition.onTranscript(text);
  }
  async function played(trigger:()=>void,cue?:string) {
    const checkpoint=once(socket,"checkpoint",{signal:AbortSignal.timeout(3000)});
    trigger();
    const [name]=await checkpoint;
    // A brief acknowledgment can arrive while the carrier is playing the reply.
    if (cue) say(cue);
    receive({event:"playedStream",name});
    const heard=transcript.at(-1);
    assert.equal(heard?.speaker,"Agent");
    return heard.text;
  }
  const opening=await played(()=>receive({event:"start",start:{streamId:randomUUID(),callId:carrier,
    mediaFormat:{encoding:"audio/x-mulaw",sampleRate:8000}}}));
  assert.match(opening,/ఏఐ/);
  return {say,ask:(text:string,cue?:string)=>played(()=>say(text),cue),languages,transcript,spoken,
    requests:()=>requests,stopped:()=>stopped};
}

test("Telugu replay retains the caller's words, confirms language twice and answers both name requests",async t=>{
  const call=await replay(t);
  const phrases=["హా, మాట్లాడండి.","హలో.","ఆ.","తెలుగు తెలుగు.","హలో.","చిల్లరావా?","ఆ?",
    "తెలుగు తెలుగు.","నీ పేరేంటి విఠల్? నీ పేరేంటి?","మీ పేరేంటి?","ఆ?","ఏంటండి వడు జొన్న?"];
  assert.equal(await call.ask(phrases[0],phrases[1]),answers.overview);
  call.say(phrases[2]);
  assert.match(await call.ask(phrases[3],phrases[4]),/తెలుగు/);
  assert.equal(call.requests(),0);
  await call.ask(phrases[5],phrases[6]);
  const before=call.requests();
  assert.match(await call.ask(phrases[7]),/తెలుగు/);
  assert.match(await call.ask(phrases[8]),/మేరా/);
  assert.match(await call.ask(phrases[9],phrases[10]),/మేరా/);
  assert.equal(call.requests(),before);
  await call.ask(phrases[11]);
  assert.deepEqual(call.languages,["Telugu"]);
  assert.deepEqual(call.transcript.filter(t=>t.speaker==="Contact").map(t=>t.text),phrases);
  const replies=call.transcript.filter(t=>t.speaker==="Agent").map(t=>t.text);
  assert.deepEqual(replies,call.spoken);
  assert.doesNotMatch(replies.slice(2).join(" "),/విఠల్|హెల్ప్ పేజీ|ప్రాక్టీస్ చేయొచ్చు/);
});

test("language and identity detours preserve MCQ context and compound requests keep the question",async t=>{
  const call=await replay(t);
  assert.equal(await call.ask("నాకు ఎంసీక్యూ టెస్ట్ ఉంది."),answers.mcq);
  assert.match(await call.ask("తెలుగులో మాట్లాడండి."),/తెలుగు/);
  assert.match(await call.ask("మీ పేరేంటి? తెలుగులో చెప్పండి."),/మేరా/);
  assert.equal(await call.ask("మరి ఫోన్‌లో?"),answers.mcqMobile);
  assert.equal(await call.ask("తెలుగులో మాట్లాడండి, ధర ఎంత?"),answers.pricing);
  assert.equal(call.transcript.at(-2)?.text,"తెలుగులో మాట్లాడండి, ధర ఎంత?");
  assert.deepEqual(call.languages,["Telugu"]);
  assert.equal(call.requests(),0);
});

test("unavailable languages preserve the current stream and a stop request takes priority",async t=>{
  const call=await replay(t);
  assert.match(await call.ask("Please speak English."),/అందుబాటులో లేదు/);
  assert.deepEqual(call.languages,["Telugu"]);
  assert.equal(call.stopped(),false);
  assert.match(await call.ask("హిందీలో మాట్లాడండి. మళ్లీ కాల్ చేయకండి."),/థాంక్స్/);
  assert.equal(call.stopped(),true);
  assert.deepEqual(call.languages,["Telugu"]);
  assert.equal(call.requests(),0);
});

test("an actual language switch answers the embedded question in the new language",async t=>{
  const call=await replay(t);
  const request="हिंदी में बात करें। आपका नाम क्या है?";
  const reply=await call.ask(request);
  assert.match(reply,/नाम/);
  assert.match(reply,/మేరా/);
  assert.equal(call.transcript.at(-2)?.text,request);
  assert.deepEqual(call.languages,["Telugu","Hindi"]);
  assert.match(await call.ask("తెలుగు తెలుగు."),/తెలుగు/);
  assert.deepEqual(call.languages,["Telugu","Hindi","Telugu"]);
  assert.equal(call.requests(),0);
});
