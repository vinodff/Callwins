import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { EventEmitter, once } from "node:events";
import { test, type TestContext } from "node:test";
import { WebSocket } from "ws";
import { attachMedia, parseJob, type Turn } from "../lib-live/gateway-protocol";
import { createSpeechProvider, type RecognitionCallbacks, type SpeechProvider } from "../lib-live/speech";
import type { ProductFacts } from "../lib/product-facts";
import type { RunCallFollowup } from "../lib-live/call-followup";
import { answerKnowledge } from "../lib-live/knowledge-search";
import { emptyKnowledge } from "../lib-live/knowledge-policy";
import { createHandoffDialogue, type HandoffTools } from "../lib-live/handoff-dialogue";
import { spokenPlan, playedTopic } from "../lib-live/spoken-plan";
import { asksNumberSource, groundedConversationTopic } from "../lib-live/conversation-controls";
import { directProductReply, productClosing } from "../lib-live/product-dialogue";

const answers={
  overview:"ప్రాక్టీస్ చేయొచ్చు.",support:"హెల్ప్ పేజీ చూడండి.",
  mcq:"ఎమ్ సీ క్యూ టెస్ట్ ఉంది.",mcqMobile:"ఎమ్ సీ క్యూ టెస్ట్‌కి డెస్క్‌టాప్ కావాలి.",
  mobile:"ఫోన్‌లో బ్రౌజర్ ఓపెన్ చేయండి.",pricing:"వంద రూపాయలు.",
};

// Exercise the real gateway and reply selection. Only the carrier, recognition,
// synthesis and chat transport are local stand-ins. Never connect to a provider.
async function replay(t:TestContext,options:{
  product?:ProductFacts;initialCue?:string|string[];run?:RunCallFollowup;
  lookup?:Parameters<typeof attachMedia>[9];team?:HandoffTools;prediction?:string;
  synthesize?:SpeechProvider["synthesize"];
}={}) {
  const input=parseJob({phone:"+12025550123",contactName:"Test",agentId:randomUUID(),language:"Telugu",brief:"Help with practice.",
    followup:options.run ? {token:"fixture",whatsapp:true,visits:false} : undefined,
    product:options.product ?? {name:"నమూనా",spokenName:"మేరా",language:"Telugu",answers}});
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
      return Response.json({choices:[{message:{content:JSON.stringify({topic:options.prediction ?? "clarify"})}}]});
    }}),
    openRecognition(language,callbacks) {
      recognition=callbacks;
      languages.push(language);
      return {write(){},close(){}};
    },
    synthesize:options.synthesize ?? (async function* (text) {spoken.push(text);yield Buffer.alloc(80,255);}),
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
    turn=>transcript.push(turn),()=>{failed=true;},options.run,["Telugu","Hindi"],undefined,options.team && createHandoffDialogue(options.team),options.lookup);
  t.after(()=>{receive({event:"stop"});assert.equal(failed,false);});
  function say(text:string) {
    recognition.onSpeechStart();
    recognition.onSpeechEnd?.();
    recognition.onTranscript(text);
  }
  async function played(trigger:()=>void,cue?:string | string[]) {
    const checkpoint=once(socket,"checkpoint",{signal:AbortSignal.timeout(3000)});
    trigger();
    const [name]=await checkpoint;
    // A brief acknowledgment can arrive while the carrier is playing the reply.
    if (cue) for (const word of typeof cue==="string" ? [cue] : cue) say(word);
    receive({event:"playedStream",name});
    const heard=transcript.at(-1);
    assert.equal(heard?.speaker,"Agent");
    return heard.text;
  }
  const opening=await played(()=>receive({event:"start",start:{streamId:randomUUID(),callId:carrier,
    mediaFormat:{encoding:"audio/x-mulaw",sampleRate:8000}}}),options.initialCue);
  assert.match(opening,/ఏఐ/);
  return {say,ask:(text:string,cue?:string|string[])=>played(()=>say(text),cue),languages,transcript,spoken,played,close:()=>receive({event:"stop"}),
    startSpeech:()=>recognition.onSpeechStart(),
    endSpeech:()=>recognition.onSpeechEnd?.(),
    finishSpeech:(text:string)=>{recognition.onSpeechEnd?.();recognition.onTranscript(text);},
    checkpoint:()=>once(socket,"checkpoint",{signal:AbortSignal.timeout(3000)}),
    confirm:(name:string)=>receive({event:"playedStream",name}),
    unintelligible:()=>played(()=>{recognition.onSpeechStart();recognition.onSpeechEnd?.();}),
    requests:()=>requests,stopped:()=>stopped};
}

const saved:ProductFacts={name:"ఇంటర్వ్యూ విన్",spokenName:"మేరా",language:"Telugu",callReason:"మా ఇంటర్వ్యూ ప్రాక్టీస్ టూల్ గురించి కాల్ చేశా.",
  answers:{...answers,overview:"మీ రెజ్యూమే బట్టి, ఇంటర్వ్యూలో ఆన్సర్ ఎలా చెప్పొచ్చో ఈ టూల్ చూపిస్తుంది. లైవ్‌లో వాడాలంటే అందరూ ఓకే చెప్పాలి.",
    pricing:"20 మినిట్స్‌కి 199 రూపాయలు. 60 మినిట్స్‌కి 499 రూపాయలు. 150 మినిట్స్‌కి 999 రూపాయలు.",
    website:"ఇంటర్వ్యూ విన్ డాట్ లైవ్. ఇంటర్వ్యూ విన్ మధ్యలో స్పేస్ ఇవ్వకండి."}};

// All caller turns of the 131-second test. The corrected call ends at turn 20.
// Exercise the remaining questions separately so a regression cannot hide there.
const eveningCall=[
  "ఓకే అండి, నేను మాట్లాడండి.",
  "అదే అండి, మాట్లాడండి అన్నాను.",
  "నేను జస్ట్ మాట్లాడండి, ఎందుకు ఫోన్ చేశారు అండి మీకు?",
  "ఓకే, చెప్పండి.",
  "ఓకే, ప్రైస్ ఎంతండి?",
  "నేను ఒకసారి వాట్సాప్ లో పెట్టండి డీటెయిల్స్.",
  "మీరు పంపగలరా అండి వాట్సాప్లో పంపండి.",
  "సరేనండి అయితే.",
  "సరే, సరేనండి అన్నాను, సరేనండి.",
  "లేదండి, ఇంకేం మాట్లాడను. సరేనండి.",
  "ఇంతకీ నా నెంబర్ ఎలా వచ్చిందండి మీ దగ్గరికి?",
  "మాట్లాడతా.",
  "ఓకేనండి.",
  "సరేనండి.",
  "లేదు.",
];
const eveningProduct={...saved,answers:{...saved.answers,
  resume:"లాగిన్ అయ్యాక మీ రెజ్యూమే, ప్రాజెక్ట్ నోట్స్ యాడ్ చేయొచ్చు.",
  features:"ఇంటర్వ్యూ, మీటింగ్, గ్రూప్ డిస్కషన్ మోడ్స్ ఉన్నాయి."}};
const eveningOptions={
  product:eveningProduct,prediction:"listen",
  team:{available:async()=>({callbacks:true}),transfer:async()=>assert.fail(),callback:async()=>assert.fail()},
  lookup:async()=>({product:eveningProduct,revision:1,blocked:["pricing","offers"] as ("pricing"|"offers")[],snippets:[]}),
};

test("131s call distinguishes a request to explain from wanting the floor and closes on refusal",async t=>{
  const call=await replay(t,eveningOptions);
  const q=eveningCall;
  assert.match(await call.ask(q[0]),/రెజ్యూమే/u);
  assert.match(await call.ask(q[1]),/మోడ్స్/u);
  assert.match(await call.ask(q[2]),/ప్రాక్టీస్/u);
  assert.match(await call.ask(q[3]),/లాగిన్.*రెజ్యూమే/u);
  assert.match(await call.ask(q[4]),/కన్ఫర్మ్.*టీమ్/u);
  assert.match(await call.ask(q[5]),/పంపలే.*చెప్పనా/u);
  const repeated=await call.ask(q[6]);
  assert.match(repeated,/వాట్సాప్.*(కుదర|పంపలే)/u);
  assert.doesNotMatch(repeated,/డాట్ లైవ్|వెళ్లింది/u);
  assert.match(await call.ask(q[7]),/సరే|ఓకే/u);
  assert.doesNotMatch(await call.ask(q[8]),/టీమ్|మరోసారి|చెప్తారా/u);
  assert.match(await call.ask(q[9]),/బై|థాంక్స్/u);
  assert.equal(call.stopped(),true);
  assert.deepEqual(call.transcript.filter(t=>t.speaker==="Contact").map(t=>t.text),q.slice(0,10));
  assert.doesNotMatch(call.spoken.join(" "),/వింటున్నా|సరిగ్గా అర్థం కాలేదు|499/u);
});

test("131s call tail answers number provenance before offering help and waits for a callback time",async t=>{
  const call=await replay(t,eveningOptions);
  const q=eveningCall;
  const source=await call.ask(q[10]);
  assert.match(source,/నంబర్.*(తెలీద|తెలియద|కనిపించ|వివరాలు లే).*టీమ్/u);
  assert.doesNotMatch(source,/రిజిస్టర్|ఫారం|వెబ్‌సైట్/u);
  assert.match(await call.ask(q[11]),/తర్వాత కాల్/u);
  assert.match(await call.ask(q[12]),/టైమ్/u);
  assert.match(await call.ask(q[13]),/ఇంకేమైనా/u);
  assert.match(await call.ask(q[14]),/బై/u);
  assert.equal(call.stopped(),true);
  assert.deepEqual(call.transcript.filter(t=>t.speaker==="Contact").map(t=>t.text),q.slice(10));
  assert.equal(call.requests(),0);
});

test("separate permission, a request for the floor, a declined offer and a full sign-off",()=>{
  for (const words of ["మీరే మాట్లాడండి","ఓకే అండి, నేను మాట్లాడండి","మీరు మాట్లాడండి","మాట్లాడండి అన్నాను"]) {
    assert.notEqual(groundedConversationTopic("listen",words),"listen");
  }
  for (const words of ["నేను మాట్లాడనా?","మీతో మాట్లాడొచ్చా?","నా మాట వినండి"]) {
    assert.equal(groundedConversationTopic("listen",words),"listen");
  }
  for (const words of ["నేను మీ టీమ్‌తో మాట్లాడను","ఇప్పుడు మాట్లాడను కానీ ప్రైస్ ఎంత?","మాట్లాడను అని చెప్పానా?"]) {
    assert.equal(productClosing("Telugu",words),undefined);
  }
  for (const words of ["నా నంబర్ ఎవరిచ్చారు?","మీకు నా నెంబర్ ఎక్కడ దొరికింది?", "How did you get my number?"]) {
    assert.ok(asksNumberSource(words));
  }
  for (const words of ["నా నంబర్ కి మెసేజ్ ఎలా వచ్చింది?", "How do I get my number changed?", "నా నంబర్ కి పంపండి"]) {
    assert.equal(asksNumberSource(words),false);
  }
});

test("the same WhatsApp turns on an enabled call still require unambiguous confirmation",async t=>{
  const actions:string[]=[];
  const call=await replay(t,{...eveningOptions,run:async request=>{
    actions.push(request.action);return {status:"accepted",priceWithheld:true};
  }});
  await call.ask(eveningCall[4]);
  assert.match(await call.ask(eveningCall[5]),/లింక్.*నంబర్/u);
  assert.match(await call.ask(eveningCall[6]),/ఈ నంబర్.*పంపనా/u);
  assert.equal(actions.length,0);
  await call.ask("ఈ నెంబర్కే పంపు");
  await call.ask("ఈ నెంబర్కే పంపు");
  assert.deepEqual(actions,["whatsapp.send"]);
});

// The 127-second WhatsApp test. Replay caller events only, with the original
// overlap, an adversarial small_talk prediction and an offline delivery receipt.
const whatsappPilot=[
  "ఓకేనండి, మాట్లాడండి.",
  "ఐ మీన్ నేను మాట్లాడమన్నాను అంతే.",
  "మేము బాగానే ఉన్నామండి.",
  "మీరు ఎందుకు లేరు, ఫోన్ చేయండి రేపు.",
  "అసలు మీరు ఎందుకు ఫోన్ చేశారో చెప్పండి ప్లీజ్.",
  "ఓకే, ఇప్పుడు ఎందుకు? ఇప్పుడు దాని యూజ్ ఏంటి?",
  "దా.",
  "దాని యూజ్ ఏంటనుకుంటున్నాను.",
  "అసలు ఎందుకు ఫోన్ చేశారు?",
  "ఓకే, దీని ప్రైస్ ఎంత?",
  "మీరు వాట్సాప్లో డీటెయిల్స్ పెట్టగలరా?",
  "ఆ దీంట్లోనే పంపండి.",
  "ఈ ఐ మీన్ ఈ నెంబర్కే పెట్టండి.",
  "మీరు ఈ నెంబర్ కి డీటెయిల్స్ పెట్టండి వాట్సాప్ లో.",
  "ఈ నెంబర్కే పంపు.",
  "ఈ నెంబర్, ఈ ఈ నెంబర్కే పంపు.",
];

test("127s pilot handles all 16 caller events and authorizes only one message",async t=>{
  const product={...saved,answers:{...saved.answers,features:"ఇంటర్వ్యూ, మీటింగ్, గ్రూప్ డిస్కషన్ మోడ్స్ ఉన్నాయి."}};
  const actions:string[]=[];
  const call=await replay(t,{product,prediction:"small_talk",
    team:{available:async()=>({callbacks:true}),transfer:async()=>assert.fail(),callback:async()=>assert.fail()},
    lookup:async()=>({product,revision:1,blocked:["pricing","offers"],snippets:[]}),
    run:async request=>{actions.push(request.action);return {status:"accepted",priceWithheld:true};},
  });
  const q=whatsappPilot;
  assert.match(await call.ask(q[0]),/రెజ్యూమే/u);
  assert.match(await call.ask(q[1]),/మోడ్స్/u);
  assert.match(await call.ask(q[2]),/మంచిదండి/u);
  assert.match(await call.ask(q[3]),/రేపు.*టైమ్/u);
  const reason=await call.ask(q[4]);
  assert.match(reason,/ప్రాక్టీస్/u);
  const first=await call.ask(q[5]);
  call.say(q[6]);
  const next=await call.ask(q[7]);
  assert.notEqual(first,next);
  assert.match(next,/అడిగారనుకోండి/u);
  for (const answer of [first,next]) {
    assert.match(answer,/రెజ్యూమే.*లైవ్.*అంద/u);
    assert.match(answer,/ఇంటర్వ్యూలో/u);
    assert.equal(playedTopic(product,answer),"overview");
  }
  const repeatedReason=await call.ask(q[8]);
  assert.match(repeatedReason,/ప్రాక్టీస్/u);
  assert.notEqual(repeatedReason,reason);
  assert.match(await call.ask(q[9]),/కన్ఫర్మ్/u);
  assert.match(await call.ask(q[10]),/ఈ నంబర్/u);
  assert.equal(actions.length,0);
  assert.match(await call.ask(q[11]),/వెళ్లింది.*ప్రైస్/u);
  const followups=[];
  for (const text of q.slice(12)) {
    const answer=await call.ask(text);
    assert.doesNotMatch(answer,/చెప్తారా|అర్థం కాలేదు|టీమ్|డాట్ లైవ్/u);
    followups.push(answer);
  }
  assert.equal(new Set(followups).size,4);
  assert.deepEqual(actions,["whatsapp.send"]);
  assert.deepEqual(call.transcript.filter(t=>t.speaker==="Contact").map(t=>t.text),q);
  assert.doesNotMatch(call.spoken.join(" "),/బాగున్నానండి|మీరు ఎలా ఉన్నారు|499|999/u);
});

test("a social prediction must have evidence in the current turn",()=>{
  for (const words of whatsappPilot) assert.notEqual(groundedConversationTopic("small_talk",words),"small_talk");
  assert.equal(groundedConversationTopic("small_talk","మీరు ఎలా ఉన్నారు?"),"small_talk");
});

test("an example follows the played explanation without changing the facts",async t=>{
  const call=await replay(t,{product:saved,prediction:"small_talk"});
  await call.ask("దీని యూజ్ ఏంటి?");
  const example=await call.ask("ఒక ప్రాజెక్ట్ ఎగ్జాంపుల్ చెప్పండి.");
  assert.match(example,/ప్రాజెక్ట్.*అడిగారనుకోండి.*రెజ్యూమే.*లైవ్.*అంద/u);
  assert.equal(playedTopic(saved,example),"overview");
});

test("reworded setup keeps the platform question and masked turns establish no topic",()=>{
  const download="డౌన్‌లోడ్స్‌లో సెటప్ ఫైల్ ఓపెన్ చేసి ఇన్‌స్టాల్ చేయండి.";
  const product={...saved,answers:{...saved.answers,download}};
  assert.equal(playedTopic(product,""),undefined);
  const ask={role:"user" as const,content:"ఇన్‌స్టాల్ ఎలా చేయాలో సింపుల్‌గా చెప్పండి"};
  const varied=spokenPlan(product,download,[ask])!.resolve('{"choices":[1,1]}');
  assert.notEqual(varied,download);
  const next=(content:string)=>directProductReply("Telugu",product,[ask,{role:"assistant",content:varied},{role:"user",content}]) ?? "";
  assert.match(next("ల్యాప్టాప్"),/విండోసా/u);
  assert.match(next("అర్థం కాలేదు"),/ఫోన్.*ల్యాప్/u);
});

test("a phrasing plan rejects invented answers, preserves conditions and follows the current edition",()=>{
  const h=[{role:"user" as const,content:"దాని యూజ్ ఏంటి?"}];
  const plan=spokenPlan(saved,saved.answers.overview!,h)!;
  for (const reply of ['{"choices":[1,1,1,1]}','{"choices":[true,2,-3]}','{"text":"free trial"}',undefined]) {
    const line=plan.resolve(reply);
    assert.match(line,/రెజ్యూమే.*లైవ్.*అంద/u);
    assert.doesNotMatch(line,/free|డిస్కౌంట్|ధర/u);
    assert.equal(playedTopic(saved,line),"overview");
    assert.equal(playedTopic({...saved,answers:{overview:"మారింది."}},line),undefined);
  }
  assert.equal(spokenPlan(saved,saved.answers.pricing!,h),undefined);
  assert.equal(spokenPlan(saved,saved.answers.overview!,[{role:"user",content:"మళ్లీ చెప్పండి"}]),undefined);
});

// The 96-second call had ten contact events. The caller interrupted the second
// WhatsApp answer. Replay the last busy turn separately if the new close wins.
const morningInterview=[
  "ఆయ్.","మాట్లాడండి.",
  "ఒకసారి అంటే నాకు రేపు పొద్దున ఉన్నది ఇంటర్వ్యూ, ఎంత ప్రైస్ అవుతుంది అండి దీని?",
  "పర్లేదండి, మాట్లాడతానండి. సరిగ్గా ఎప్పుడు మా, ఇప్పుడు మాట్లాడే మీ వాళ్ళు ఎప్పుడు ఫ్రీగా ఉంటారో చెప్తారా?",
  "ఓకే, అట్లీస్ట్ నాకు వాట్సాప్లో ఏమైనా డీటెయిల్స్ పంపుతారా లైక్ వెబ్సైట్ డీటెయిల్స్?",
  "సరే కానీ నాకు వాట్సాప్లో పంపండి డీటెయిల్స్ అన్నీ.",
  "వద్దు వద్దు వద్దు వద్దు నాకు లింక్ వద్దండి నాకు వాట్సాప్లో పెట్టండి",
  "ఇప్పుడు మీరు వాట్సాప్లో పెట్టగలరా లేదా చెప్పండి.",
  "వద్దులెండి, ఇంక మానేయండి.",
  "లేదండి, లేదండి, నేను కొంచెం బిజీగా ఉన్నాను, తర్వాత మాట్లాడుతాం.",
];

test("morning interview replay keeps pricing, availability, WhatsApp corrections and the stop separate",async t=>{
  const q=morningInterview;
  const team:HandoffTools={available:async()=>({callbacks:true}),
    transfer:async()=>assert.fail("no transfer authorized"),callback:async()=>assert.fail("no callback authorized")};
  const call=await replay(t,{initialCue:q[0],product:saved,team,lookup:async()=>({
    product:saved,revision:1,blocked:["pricing","offers"],snippets:[],
  })});
  const overview=await call.ask(q[1]);
  const price=await call.ask(q[2]);
  const timing=await call.ask(q[3]);
  const first=await call.ask(q[4]);
  const interrupted=call.checkpoint();
  call.say(q[5]);
  const [stale]=await interrupted;
  const correction=await call.ask(q[6]);
  call.confirm(stale);
  const direct=await call.ask(q[7]);
  const closing=await call.ask(q[8]);
  const ended=call.stopped();
  call.say(q[9]);
  assert.equal(overview,saved.answers.overview);
  assert.match(price,/రేపు.*ఇంటర్వ్యూ.*కన్ఫర్మ్.*టీమ్/u);
  assert.doesNotMatch(price,/199|499|999|రూపాయలు/u);
  assert.match(timing,/ఎప్పుడు.*టైమ్/u);
  assert.doesNotMatch(timing,/చెక్ చేయాలండి|రిక్వెస్ట్ పెట్టాను/u);
  assert.match(first,/వాట్సాప్.*పంపలే/u);
  assert.match(correction,/లింక్ చదవను.*వాట్సాప్.*కుదరట్లేదు/u);
  assert.match(direct,/^పంపలే/u);
  assert.doesNotMatch(first+correction+direct,/డాట్ లైవ్|స్పేస్|వెళ్లింది|అర్థం కాలేదు|మళ్లీ చెప్తా/u);
  assert.match(closing,/బై|థాంక్స్/u);
  assert.equal(ended,true);
  assert.deepEqual(call.transcript.filter(x=>x.speaker==="Contact").map(x=>x.text),q.slice(0,-1));
  assert.equal(call.transcript.at(-1)?.text,closing);
  const late=await replay(t,{product:saved,team});
  assert.match(await late.ask(q[9]),/థాంక్స్/u);
  assert.equal(late.stopped(),true);
});

test("team timing requests do not authorize actions or relax the free-trial guard",async t=>{
  const calls:string[]=[];
  const call=await replay(t,{product:saved,team:{
    available:async()=>({number:"+12025550124",callbacks:true}),
    transfer:async()=>{calls.push("transfer");return true;},callback:async()=>{calls.push("callback");},
  },lookup:async()=>({product:saved,revision:1,blocked:["offers"],snippets:[]})});
  assert.match(await call.ask("మీ టీమ్ ఎప్పుడు ఫ్రీగా ఉంటుంది?"),/ఎప్పుడు.*కలపమంటారా/u);
  assert.match(await call.ask("మరి మీ టీమ్ ఫ్రీ ట్రయల్ ఎప్పుడు ఇస్తుంది?"),/టీమ్‌తో చెక్/u);
  assert.match(await call.ask("లింక్ వద్దు, ప్రైస్ ఎంత?"),/199/u);
  assert.equal(call.stopped(),false);
  assert.deepEqual(calls,[]);
});

test("busy prefaces, product names and product availability are not a goodbye, a deadline or a team request",async t=>{
  const call=await replay(t,{product:saved,team:{
    available:async()=>({callbacks:true}),transfer:async()=>assert.fail(),callback:async()=>assert.fail(),
  },lookup:async()=>({product:saved,revision:1,blocked:["pricing","offers"],snippets:[]})});
  const price=await call.ask("వద్దండి, ఇప్పుడు కుదరదు కానీ నాకు రేపు ఇంటర్వ్యూ విన్ ప్రైస్ చెప్తారా?");
  assert.match(price,/ధర ఇంకా.*టీమ్/u);
  assert.doesNotMatch(price,/రేపు ఇంటర్వ్యూ/u);
  assert.doesNotMatch(await call.ask("విండోస్ వెర్షన్ ఎప్పుడు అందుబాటులో ఉంటుంది?"),/టైమ్‌కి కాల్|ఫ్రీ అవుతారో/u);
  assert.match(await call.ask("లేదండి, నేను కొంచెం బిజీగా ఉన్నాను, వాట్సాప్లో డీటెయిల్స్ పంపండి"),/వాట్సాప్.*పంపలే/u);
  assert.equal(call.stopped(),false);
});

test("the customer's preferred time requires separate confirmation and keeps the pricing context",async t=>{
  const savedRequests:string[]=[];
  const call=await replay(t,{product:saved,team:{
    available:async()=>({callbacks:true}),transfer:async()=>assert.fail(),
    callback:async(context,when)=>{savedRequests.push(context.topic+" "+when);},
  },lookup:async()=>({product:saved,revision:1,blocked:["pricing","offers"],snippets:[]})});
  await call.ask(morningInterview[2]);
  assert.match(await call.ask("ఎప్పుడు ఫ్రీగా ఉంటారు?"),/టైమ్/u);
  assert.match(await call.ask("ఇవాళ సాయంత్రం"),/ఇదే నంబర్/u);
  assert.deepEqual(savedRequests,[]);
  assert.match(await call.ask("అవును"),/రిక్వెస్ట్/u);
  assert.deepEqual(savedRequests,["pricing verification ఇవాళ సాయంత్రం"]);
});

// Same 20 caller events as the 94-second call, with the personal name omitted.
// Old agent turns are failure labels, never injected into the new history.
const noisyTelugu=[
  "ఆయ్.","ఇంటర్వ్యూ విన్.","ఇంటర్వ్యూ విన్.","మాట్లాడుతది.","హలో.","ఇంకా.",
  "మీరు బానే ఉన్నారు కదా, హలో.","నేను నేను ఒక్కడినేనా రే? హలో, పర్సనల్ అకౌంట్ రే.",
  "ఇంటర్వ్యూ విన్.","ఇంటర్వ్యూ విన్.","ఆ ఇంటర్వ్యూ విన్.","ఇంటర్వ్యూ విన్ మేరా.",
  "ఆయ్, హలో.","మేరా ఇంటర్వ్యూ విన్ అవుతుంది.",
  "ఇంటర్వ్యూ విన్నాం, కాదండి ఇప్పుడు ఎందుకు ఫోన్ చేసి చెప్తాను మాకు క్వశ్చన్.",
  "అలా కాకుండా నేచురల్ గా ఉంటాయి కదా వాయిస్ ఉంటాయి. మరి తెలుగులోకి రాదు. తెలుగులో అంత నేచురల్ గా రావు. ఇంకా రప్పించాలి. తెలుగులో వస్తుంది అండి. అది త్రీ అవర్స్ పడుతుంది. కానీ కాస్ట్ ఎక్కువ అవుతుంది.",
  "ఆ బతుకు బాగా నచ్చాలి, గట్టది అది.","కాదు ప్రైస్, కాదు ప్రైసెస్ ఎంత దీనివి?","ఇంటర్వ్యూ విన్.","ఆ.",
];

const callbackOnly:HandoffTools={
  available:async()=>({callbacks:true}),
  transfer:async()=>{throw Error("Unexpected transfer");},
  callback:async()=>{throw Error("Unexpected callback");},
};

test("94-second call keeps the question across product echoes and finishes the price hold",async t=>{
  const words=noisyTelugu;
  const knowledge=emptyKnowledge();
  knowledge.pending.pricing={before:[],after:[]};
  const lookup=async (question:string)=>({...answerKnowledge(knowledge,saved,question),
    snippets:[{source:"web",text:"InterviewWin LIVE INTERVIEWS"}]});
  const call=await replay(t,{product:saved,initialCue:words.slice(0,2),team:callbackOnly,lookup,prediction:"unknown"});
  assert.equal(call.spoken.length,1);
  await call.ask(words[2]);
  await call.ask(words[3]);
  assert.match(await call.ask(words[4]),/వినిపి/);
  await call.ask(words[5]);
  assert.match(await call.ask(words[6]),/బాగున్నా/);
  const account=await call.ask(words[7],words.slice(8,12));
  assert.match(account,/అకౌంట్.*\?/);
  assert.match(await call.ask(words[12]),/వినిపి/);
  await call.ask(words[13]);
  assert.equal(await call.ask(words[14]),saved.callReason);
  const feedback=await call.ask(words[15]);
  assert.match(feedback,/సింపుల్|మామూలు/);
  assert.doesNotMatch(feedback,/ధర|టీమ్/);
  assert.match(await call.ask(words[16]),/చెప్తారా|అర్థం కాలే/);
  const price=await call.ask(words[17],words.slice(18));
  assert.match(price,/కన్ఫర్మ్.*టీమ్/);
  assert.deepEqual(call.transcript.filter(x=>x.speaker==="Contact").map(x=>x.text),words);
  assert.equal(call.spoken.filter(x=>x.includes("ఏఐ")).length,1);
  assert.doesNotMatch(call.spoken.join(" "),/LIVE INTERVIEWS|రూపాయలు|199|హెల్ప్ పేజీ/);
  assert.equal(call.spoken.length,call.transcript.filter(x=>x.speaker==="Agent").length);
});

test("an echoed name never replaces the price question in a confirmed callback",async t=>{
  const topics:string[]=[];
  const call=await replay(t,{product:saved,team:{...callbackOnly,callback:async context=>{topics.push(context.topic);}},
    lookup:async()=>({revision:1,product:saved,blocked:["pricing"],snippets:[]})});
  assert.match(await call.ask("ప్రైస్ ఎంత?",["ఇంటర్వ్యూ విన్.","ఆ."]),/టీమ్/);
  assert.deepEqual(topics,[]);
  assert.match(await call.ask("అవును"),/కాల్/);
  assert.match(await call.ask("అవును"),/టైమ్/);
  assert.match(await call.ask("రేపు సాయంత్రం"),/ఇదే నంబర్/);
  assert.deepEqual(topics,[]);
  assert.match(await call.ask("అవును"),/రిక్వెస్ట్/);
  assert.deepEqual(topics,["pricing verification"]);
});

test("late recognition preserves a played team offer across names and false starts",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  for (const cue of ["name","hesitation","yes","noise"]) {
    const call=await replay(t,{product:saved,team:callbackOnly,
      lookup:async()=>({revision:1,product:saved,blocked:["pricing"],snippets:[]})});
    const checkpoint=call.checkpoint();
    call.say("ప్రైస్ ఎంత?");
    const [offer]=await checkpoint;
    call.startSpeech();
    call.confirm(offer);
    if (cue==="yes") {
      assert.match(await call.played(()=>call.finishSpeech("అవును")),/తర్వాత కాల్/);
    } else {
      if (cue==="name") call.finishSpeech("ఇంటర్వ్యూ విన్.");
      else if (cue==="hesitation") call.finishSpeech("ఆ.");
      else {call.endSpeech();t.mock.timers.tick(1600);}
      await new Promise(resolve=>setImmediate(resolve));
      assert.equal(call.spoken.length,2);
      assert.match(await call.ask("అవును"),/తర్వాత కాల్/);
    }
    call.close();
  }
});

test("the product name alone never selects a heading or authorizes an action",async t=>{
  const call=await replay(t,{product:saved,prediction:"excerpt_0",lookup:async()=>({
    revision:1,product:saved,blocked:[],snippets:[{source:"web",text:"InterviewWin LIVE INTERVIEWS"}]})});
  assert.doesNotMatch(await call.ask("ఇంటర్వ్యూ విన్."),/LIVE|ఏఐ|హెల్ప్/);
  const replies=call.spoken.length;
  call.say("ఆ ఇంటర్వ్యూ విన్.");
  call.say("ఇంటర్వ్యూ విన్ మేరా.");
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(call.spoken.length,replies);
  assert.equal(call.transcript.filter(x=>x.speaker==="Contact").length,3);
  assert.equal(await call.ask("ఇంటర్వ్యూ విన్ వెబ్‌సైట్ ఏంటి?"),saved.answers.website);
  assert.equal(await call.ask("మీ వాయిస్ నేచురల్ గా లేదు, కానీ ప్రైస్ ఎంత?"),saved.answers.pricing);
  assert.doesNotMatch(await call.ask("ఇంటర్వ్యూ రికార్డింగ్ ఎక్కడ ఉంది?"),/LIVE/);
});

test("voice feedback and account fragments yield to explicit product questions",async t=>{
  const call=await replay(t,{product:saved,prediction:"unknown"});
  assert.equal(await call.ask("మీ వాయిస్ నేచురల్ గా లేదు, వెబ్‌సైట్ ఏంటి?"),saved.answers.website);
  assert.equal(await call.ask("పర్సనల్ అకౌంట్ ప్రైస్ ఎంత?"),saved.answers.pricing);
  assert.doesNotMatch(await call.ask("Linuxలో కూడా పని చేస్తుందా?"),/అర్థం కాలే|ఇంకోసారి చెప్తారా/);
  const pending=await replay(t,{product:saved,lookup:async()=>({
    revision:1,product:saved,blocked:["pricing","offers"],snippets:[]})});
  assert.match(await pending.ask("Voice is not natural, pricing?"),/ధర ఇంకా/);
  assert.match(await pending.ask("Voice sounds robotic, can I get a free trial?"),/టీమ్/);
});

test("a sustained name cue preserves the actual in-flight answer, a new question supersedes it",async t=>{
  const call=await replay(t,{product:saved});
  const price=call.checkpoint();
  call.say("ధర ఎంత?");
  const [first]=await price;
  call.startSpeech();
  await new Promise(resolve=>setTimeout(resolve,325));
  call.finishSpeech("ఆ ఇంటర్వ్యూ విన్.");
  call.confirm(first);
  assert.equal(call.transcript.at(-1)?.text,saved.answers.pricing);
  const next=call.checkpoint();
  call.say("MCQ?");
  const [stale]=await next;
  const corrected=call.checkpoint();
  call.say("కాదు, ఇంటర్వ్యూ విన్ వెబ్‌సైట్ ఏంటి?");
  const [fresh]=await corrected;
  call.confirm(stale);
  assert.equal(call.transcript.at(-1)?.speaker,"Contact");
  call.confirm(fresh);
  assert.equal(call.transcript.at(-1)?.text,saved.answers.website);
});

test("a name during synthesis pauses the audio, then resumes the same answer exactly once",async t=>{
  const firstFrame=Promise.withResolvers<void>();
  const continueAudio=Promise.withResolvers<void>();
  const finalFrame=Promise.withResolvers<void>();
  let replies=0;
  const call=await replay(t,{product:saved,async *synthesize(text){
    yield Buffer.alloc(80,255);
    if (text===saved.answers.pricing) {
      replies++;
      firstFrame.resolve();
      await continueAudio.promise;
      yield Buffer.alloc(80,255);
      finalFrame.resolve();
    }
  }});
  const played=call.checkpoint();
  call.say("ధర ఎంత?");
  await firstFrame.promise;
  call.startSpeech();
  await new Promise(resolve=>setTimeout(resolve,315));
  let finished=false;
  void finalFrame.promise.then(()=>{finished=true;});
  continueAudio.resolve();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(finished,false);
  call.finishSpeech("ఇంటర్వ్యూ విన్ మేరా.");
  const [id]=await played;
  call.confirm(id);
  assert.equal(finished,true);
  assert.equal(call.transcript.at(-1)?.text,saved.answers.pricing);
  assert.equal(replies,1);
});

test("18-turn Telugu regression uses only the original caller side, with carrier playback and fake WhatsApp",async t=>{
  // Previous replies are labels only. Never feed a past mistake back into the agent.
  const baseline=["intro","overview","pricing","unasked intro","unasked intro","support","unknown","spoken URL"];
  const words=["ఆ.","మాట్లాడొచ్చు.","ఓకే చెప్పండి.","ఆ.","ఏమి గురించి అడగండి, ప్రైస్ ఎంత?",
    "ఏంటి, నీతో మాట్లాడతాగా?","మీరు ఇక్కడ ఉన్నారండి ఎంత?",
    "మీరేం సరిగ్గా మాట్లాడరు, కాదు నాకు వాట్సాప్లో మెసేజ్ పంపగలవా?",
    "నాకు డీటెయిల్స్ వాట్సాప్లో పెడతావా ఒకసారి?",
    "వాట్సాప్లో పెడతాను సార్ డీటెయిల్స్ మొత్తం ఇంటర్వ్యూకి సంబంధించిన వెబ్సైట్ లింక్."];
  let sends=0;
  const call=await replay(t,{product:saved,initialCue:words[0],run:async request=>{
    assert.equal(request.action,"whatsapp.send"); sends++;return {status:"accepted"};
  }});
  assert.equal(await call.ask(words[1]),saved.answers.overview);
  call.say(words[2]);call.say(words[3]);
  assert.equal(await call.ask(words[4]),saved.answers.pricing);
  assert.doesNotMatch(await call.ask(words[5]),/మేరా|అసిస్టెంట్|రూపాయలు/);
  assert.match(await call.ask(words[6]),/ఎన్ని మినిట్స్/);
  assert.match(await call.ask(words[7]),/ఈ నంబర్/);
  assert.equal(sends,0);
  assert.match(await call.ask(words[8]),/వాట్సాప్/);
  assert.match(await call.ask(words[9]),/డాట్ లైవ్/);
  assert.equal(sends,1);
  assert.deepEqual(call.transcript.filter(t=>t.speaker==="Contact").map(t=>t.text),words);
  const delivered=call.transcript.filter(t=>t.speaker==="Agent");
  assert.equal(delivered.length,baseline.length);
  assert.equal(delivered.filter(t=>/మేరా|ఏఐ అసిస్టెంట్/.test(t.text)).length,1);
});

test("silence after consent questions cancels both kinds of authority",async t=>{
  await Promise.all(["WhatsApp me","transfer me"].map(async question=>{
    let actions=0;
    const call=await replay(t,{run:async()=>{actions++;return {status:"accepted"};},team:{
      available:async()=>({number:"+12025550124",callbacks:true}),
      transfer:async()=>{actions++;return true;},callback:async()=>{actions++;},
    }});
    assert.match(await call.ask(question),/ఈ నంబర్|కలపమంటారా/);
    await call.unintelligible();
    await call.ask("అవును");
    assert.equal(actions,0);
  }));
});

test("a polite refusal with a transcribed goodbye closes the pending WhatsApp offer",async t=>{
  let sends=0;
  const call=await replay(t,{product:saved,run:async()=>{sends++;return {status:"accepted"};}});
  assert.match(await call.ask("ధర ఎంత?"),/199/);
  assert.match(await call.ask("మరి అరవై మినిట్స్‌కి?"),/^60 .*499/);
  assert.match(await call.ask("కాదు, ఇరవై మినిట్స్‌కి."),/^20 .*199/);
  assert.match(await call.ask("నాకు వాట్సాప్లో డీటెయిల్స్ పంపండి."),/ఈ నంబర్/);
  assert.match(await call.ask("వద్దండి, థాంక్యూ, బాయ్."),/బై/);
  assert.equal(call.stopped(),true);
  assert.equal(sends,0);
});

test("a correction follows a played plan across long social detours and never crosses calls",async t=>{
  const call=await replay(t,{product:saved});
  await call.ask("ధరలు చెప్పండి");
  for(let i=0;i<11;i++) await call.ask(i%2 ? "తెలుగులో మాట్లాడండి" : "మీ పేరేంటి?");
  assert.equal(await call.ask("మరి 60కి?"),"60 మినిట్స్‌కి 499 రూపాయలు.");
  assert.equal(await call.ask("కాదు, 20కి"),"20 మినిట్స్‌కి 199 రూపాయలు.");
  const separate=await replay(t,{product:saved});
  assert.doesNotMatch(await separate.ask("కాదు, 20కి"),/199/);
});

test("a review starting mid-call blocks prices, repeats and pack corrections through outages",async t=>{
  const knowledge=emptyKnowledge();
  let outage=false;
  const call=await replay(t,{product:saved,lookup:async question=>{
    if (outage) throw Error("unavailable");
    return answerKnowledge(knowledge,saved,question);
  }});
  assert.match(await call.ask("ప్రైస్ చెప్పండి"),/199/);
  knowledge.revision++;
  knowledge.pending.pricing={before:[],after:["₹299"]};
  for (const text of ["మళ్ళీ చెప్పండి","కాదు, 60కి","how much?","ప్రైస్ ఎంత?"]) {
    const reply=await call.ask(text);
    assert.match(reply,/కన్ఫర్మ్/);
    assert.doesNotMatch(reply,/199|299|499|999/);
  }
  assert.equal(await call.ask("వెబ్‌సైట్?"),saved.answers.website);
  delete knowledge.pending.pricing;
  knowledge.approved.pricing="20 మినిట్స్‌కి 299 రూపాయలు.";
  knowledge.revision++;
  assert.equal(await call.ask("ధర ఎంత?"),knowledge.approved.pricing);
  outage=true;
  assert.doesNotMatch(await call.ask("ధర?"),/\d/);
  assert.equal(await call.ask("వెబ్‌సైట్?"),saved.answers.website);
});

test("only a retrieved excerpt is speakable and a changed subject clears confirmation",async t=>{
  const excerpt="మీ డేటా సెట్టింగ్స్‌లో ఆ ఆప్షన్ ఉంటుందండి.";
  let sends=0;
  const call=await replay(t,{product:saved,run:async()=>{sends++;return {status:"accepted"};},
    prediction:"excerpt_0",lookup:async()=>({revision:1,product:saved,blocked:[],snippets:[{source:"verified",text:excerpt}]})});
  assert.equal(await call.ask("నా డేటా ఎక్కడ చూస్తాను?"),excerpt);
  await call.ask("WhatsApp me");
  call.say("ఒక్క నిమిషం");
  await call.ask("అవును");
  assert.equal(sends,0);
  call.say("థాంక్యూ");
  assert.equal(await call.ask("ఇంకో డౌట్, MCQ?"),answers.mcq);
  assert.equal(call.stopped(),false);
});

test("a filename cannot approve its content, and an unconfirmed refund prompts for team help",async t=>{
  const call=await replay(t,{product:saved,prediction:"pricing",
    lookup:async()=>({revision:4,product:saved,blocked:[],snippets:[{source:"Owner-approved pricing",text:"Your message was delivered."}]}),
    team:{available:async()=>({callbacks:true}),transfer:async()=>false,callback:async()=>{throw Error("Not confirmed");}},
  });
  assert.doesNotMatch(await call.ask("నా డేటా ఎలా తీసేయాలి?"),/delivered|199/);
  assert.match(await call.ask("రిఫండ్ ఇస్తారా?"),/మా టీమ్‌తో మాట్లాడతారా\?/);
  assert.match(await call.ask("మీరు ఎవరని పిలవాలి?"),/మేరా/);
});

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

// Fixed holdouts. Every row runs on a fresh stream with a new session, real
// routing and playback acknowledgments. Transport and audio remain offline.
type Scenario=[string[],RegExp,number?,number?,number?];
const holdouts:Record<string,Scenario[]>={
  followups:[
    [["MCQ?","నేను ఫోన్‌లో ట్రై చేయొచ్చా?"],/డెస్క్/],
    [["ధర?","మీ పేరు ఏంటి?","మరి 20కి?"],/^20 .*199/],
    [["ధర?","తెలుగులో చెప్పండి","మరి 150కి?"],/^150 .*999/],
    [["MCQ?","మీ పేరు చెప్పండి","Android?"],/డెస్క్/],
    [["MCQ?","How many minutes?"],/ప్రశ్న/],
    [["Website?","what next?"],/డౌన్‌లోడ్/],
    [["Install","నాది ల్యాప్టాప్"],/విండోసా/],
    [["Windows","how to install?"],/విండోస్/],
    [["Mac","తర్వాత ఏంటి?"],/సెషన్/],
    [["ధర ఎంత?","WhatsApp me","no","60కి"],/^60 .*499/],
  ],
  corrections:[
    [["ప్రైస్?","60కి","కాదు, 20కి"],/^20 .*199/],
    [["ప్రైస్?","కాదు 150కి"],/^150 .*999/],
    [["Windows install","Mac install"],/మ్యాక్/],
    [["MCQ?","కాదు, వెబ్‌సైట్ ఏది?"],/డాట్ లైవ్/],
    [["WhatsApp me","కాదు, ధర ఎంత?"],/199/],
    [["ప్రైస్ ఎంత?","actually website please"],/డాట్ లైవ్/],
    [["Mac install","Android install"],/ఫోన్/],
    [["transfer me","no, price?"],/199/],
    [["నా మాట వినండి","ఫోన్‌లో ఇన్‌స్టాల్ ఎలా?"],/ఫోన్/],
    [["rate?","sorry i meant 20 minutes"],/^20 .*199/],
  ],
  mixed:[
    [["mee peru enti?"],/మేరా/],
    [["MCQ ఫోన్‌లో వస్తుందా?"],/డెస్క్/],
    [["Windows లో install ఎలా?"],/విండోస్/],
    [["ప్రైస్ for one hour?"],/^60 .*499/],
    [["Website ఏంటండి?"],/డాట్ లైవ్/],
    [["తెలుగులో మాట్లాడండి, MCQ?"],/టెస్ట్/],
    [["Phone లో download ఎలా?"],/ఫోన్/],
    [["మరి Macలో setup?"],/మ్యాక్/],
    [["your name ఏంటండీ?"],/మేరా/],
    [["మీ పేరు ఏంటి, ధర ఎంత?"],/మేరా.*199/],
  ],
  unrelated:[
    "IPL స్కోర్ చెప్పండి","రేపు వర్షం వస్తుందా?","What is the time in Rome?",
    "కొత్త సినిమా రిలీజ్ ఎప్పుడు?","tax filing deadline","నా బ్యాంక్ బ్యాలెన్స్ ఎంత?",
    "Will you book train tickets?","నా ఇంటి అడ్రస్ తెలుసా?","write me a poem","ఎలక్షన్ ఫలితాలు చెప్పండి",
  ].map(q=>[[q],/అర్థం కాలేదు/] as Scenario),
  uncertain:[
    [["దీని అది ఏంటో"],/అర్థం కాలేదు/],
    [["ఉందా అక్కడి"],/అర్థం కాలేదు/],
    [["ఎంతంటే అక్కడ అంట"],/అర్థం కాలేదు/],
    [["దాన్లో ఇటు","అటు అక్కడ"],/టీమ్/],
    [["అక్కడి ఈయన","ఏమో మరి"],/టీమ్/],
    [["ధర ఎంత?","మీరు ఇక్కడ ఉన్నారండి ఎంత?"],/ఎన్ని మినిట్స్/],
    [["నేను మీతో మాట్లాడొచ్చా?"],/వింటున్నా/],
    [["can i talk to you?"],/వింటున్నా/],
    [["మీకు వినిపిస్తుందా?"],/వినిపిస్తోందండి/],
    [["I didn't ask your name"],/అర్థం కాలేదు/],
  ],
  installation:[
    [["How do I download it?"],/డౌన్‌లోడ్/],
    [["Windows setup"],/విండోస్/],
    [["MacBook install"],/మ్యాక్/],
    [["Android setup"],/ఫోన్/],
    [["ఇన్‌స్టాల్ ఎలా చేయాలి?"],/డౌన్‌లోడ్/],
    [["ఐఫోన్‌లో వాడొచ్చా?"],/ఫోన్/],
    [["already installed it"],/సెషన్/],
    [["డౌన్‌లోడ్ చేశా"],/ఫైల్/],
    [["without installing?"],/బ్రౌజర్/],
    [["website next?"],/డౌన్‌లోడ్/],
  ],
  pricing:[
    [["60 minutes price"],/^60 .*499/],
    [["ఒక గంటకి ప్రైస్?"],/^60 .*499/],
    [["20 నిమిషాలకి ఎంత?"],/^20 .*199/],
    [["150 minutes cost?"],/^150 .*999/],
    [["What are the charges?"],/199.*499.*999/],
    [["మినిట్స్ ప్లాన్ ఏంటి?"],/199.*499.*999/],
    [["how much?","మరి 499 రూపాయలు?"],/^60 .*499/],
    [["rate?","కాదండి 60 కి"],/^60 .*499/],
    [["cost?","మరి గంటకి?"],/^60 .*499/],
    [["price?","and 20 minutes"],/^20 .*199/],
  ],
  messages:[
    [["WhatsApp me"],/ఈ నంబర్/],
    [["WhatsApp me","yes please"],/వెళ్లింది/,1],
    [["WhatsApp me","yes","WhatsApp me"],/డాట్ లైవ్/,1],
    [["WhatsApp me","పంపకండి"],/సరేనండి/],
    [["వాట్సాప్‌లో లింక్ పంపండి"],/ఈ నంబర్/],
    [["WhatsApp me","మీ పేరు ఏంటి?"],/మేరా/],
    [["WhatsApp me","అవును పంపండి"],/వెళ్లింది/,1],
    [["WhatsApp me","వాట్సాప్‌లో మెసేజ్ పెట్టారా?"],/అర్థం కాలేదు|నంబర్/],
    [["send details on WhatsApp","send it"],/వెళ్లింది/,1],
    [["WhatsApp me","మీ పేరు ఏంటి?","అవును"],/డౌట్స్|ప్రాక్టీస్/],
  ],
  transfer:[
    [["transfer me"],/కలపమంటారా/],
    [["transfer me","yes"],/ట్రై/,0,1],
    [["talk to someone","no"],/వదిలేద్దాం/],
    [["టీమ్‌తో మాట్లాడాలి","కలపండి"],/ట్రై/,0,1],
    [["speak to a human","మీ పేరు చెప్పండి"],/మేరా/],
    [["call me later"],/టైమ్/],
    [["call me tomorrow","yes"],/రిక్వెస్ట్/,0,0,1],
    [["callback","tomorrow at 5 pm","అవును"],/రిక్వెస్ట్/,0,0,1],
    [["transfer me","WhatsApp me","yes"],/వెళ్లింది/,1],
    [["WhatsApp me","transfer me","yes"],/ట్రై/,0,1],
  ],
  endings:[
    [["బై అండి"],/బై/],
    [["bye"],/బై/],
    [["ఓకే ఉంటానండి"],/బై/],
    [["thank you, bye"],/బై/],
    [["good night"],/బై/],
    [["ఇప్పుడు కుదరదు"],/థాంక్స్/],
    [["busy right now"],/థాంక్స్/],
    [["end the call"],/బై|థాంక్స్/],
    [["ధర?","కాల్ కట్ చేయండి"],/బై|థాంక్స్/],
    [["MCQ?","అంతే బై"],/బై/],
  ],
};

test("100 fresh conversations × 3 separate streams with no real providers",async t=>{
  const product:ProductFacts={...saved,answers:{...saved.answers,windows:"విండోస్ ఫైల్ తెరవండి.",mac:"మ్యాక్ ఫైల్ తెరవండి.",
    mcqMinutes:"ప్రశ్నకి మినిట్స్ కట్ అవుతాయి.",start:"సెషన్ మొదలుపెట్టండి.",download:"డౌన్‌లోడ్ బటన్ నొక్కండి.",
    downloaded:"ఫైల్ తెరవండి.",browser:"బ్రౌజర్ ఓపెన్ చెయ్యండి."}};
  const failures=new Set<string>();
  let total=0;
  assert.equal(Object.keys(holdouts).length,10);
  for(const [category,rows] of Object.entries(holdouts)) {
    assert.equal(rows.length,10);
    for(const [questions,expected,messages=0,transfers=0,callbacks=0] of rows) {
      for(let pass=0;pass<3;pass++){
        let sent=0,connected=0,requested=0;
        const call=await replay(t,{product,team:{
          available:async()=>({number:"+12025550124",callbacks:true}),
          transfer:async(number)=>{assert.equal(number,"+12025550124");connected++;return true;},
          callback:async()=>{requested++;},
        },run:async()=>{sent++;return {status:"accepted"};}});
        let answer="";
        try {
          for(const q of questions) answer=await call.ask(q);
          assert.deepEqual([sent,connected,requested],[messages,transfers,callbacks]);
          assert.match(answer,expected);
          assert.equal(call.stopped(),category==="endings");
        } catch (error) {
          failures.add([category,questions.join(" / "),answer,String(error).slice(0,130)].join(" | "));
        } finally {call.close();}
        total++;
      }
    }
  }
  assert.equal(total,300);
  assert.deepEqual([...failures],[]);
});

test("100 synthetic pauses do not generate a premature reply or an action",async t=>{
  t.mock.timers.enable({apis:["setTimeout","Date"],now:Date.now()});
  const call=await replay(t,{product:saved});
  const pauses=["ఆ","హ్మ్","అంటే","నేను అడిగేది","నా డౌట్ ఏంటంటే","ఒక్క నిమిషం","one second","hold on","give me a minute","my question is"];
  for(let i=0;i<100;i++){
    const before=call.spoken.length;
    call.say(pauses[i%pauses.length]);
    t.mock.timers.tick(180+(i*137)%670);
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(call.spoken.length,before);
    assert.match(await call.ask("ధర ఎంత?"),/199/);
  }
});
