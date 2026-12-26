import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import WebSocket from "ws";
import { createSpeechProvider } from "../lib-live/speech";
import { openingLine, readCallLanguageRequest, refusalGoodbye } from "../lib-live/conversation-style";
import { clearShopPriceQuestion } from "../lib-live/shop-dialogue";

test("explicit language requests match the caller’s preference and avoid incidental mentions",()=>{
  assert.deepEqual(readCallLanguageRequest("मुझे हिंदी नहीं आती है, मुझे केवल तेलुगु आती है।"),{language:"Telugu",continuation:""});
  assert.equal(readCallLanguageRequest("Can you speak English?")?.language,"English");
  assert.equal(readCallLanguageRequest("నాకు తెలుగు మాత్రమే వచ్చు.")?.language,"Telugu");
  assert.equal(readCallLanguageRequest("मुझे तेलुगु में बात करनी है")?.language,"Telugu");
  assert.equal(readCallLanguageRequest("హిందీలో మాట్లాడండి.")?.language,"Hindi");
  assert.equal(readCallLanguageRequest("I don't speak Telugu."),undefined);
  assert.deepEqual(readCallLanguageRequest("తెలుగులో మాట్లాడండి, ధర ఎంత?"),{language:"Telugu",continuation:"ధర ఎంత?"});
});

test("only clear refusals choose a localized goodbye",()=>{
  assert.equal(refusalGoodbye("English","Please don't call me again."),"All right. Thanks for your time.");
  assert.equal(refusalGoodbye("Hindi","मुझे दोबारा फ़ोन मत करना।"),"ठीक है, शुक्रिया।");
  assert.equal(refusalGoodbye("Hindi","नहीं चाहिए।"),"ठीक है, शुक्रिया।");
  assert.equal(refusalGoodbye("Telugu","నాకు వద్దండి."),"సరేనండి, థాంక్స్.");
  assert.equal(refusalGoodbye("Telugu","Please stop calling me."),"సరేనండి, థాంక్స్.");
  assert.equal(refusalGoodbye("English","No, that time won't work."),undefined);
  assert.equal(refusalGoodbye("Hindi","अभी नहीं, शाम को फ़ोन करना।"),undefined);
  assert.equal(refusalGoodbye("Telugu","ఇప్పుడు కుదరదు, సాయంత్రం ఫోన్ చేయండి."),undefined);
});

class MemorySocket extends EventEmitter {
  readyState:number=WebSocket.CONNECTING;
  bufferedAmount=0;
  messages:{event:string;audio?:string}[]=[];
  send(value:string,done?:(error?:Error)=>void) {this.messages.push(JSON.parse(value));done?.();}
  close() {this.readyState=WebSocket.CLOSED;this.emit("close");}
  terminate() {this.close();}
  receive(event:Record<string,unknown>) {this.emit("message",Buffer.from(JSON.stringify(event)));}
}
const env={SARVAM_API_KEY:"unit-sarvam",CARTESIA_API_KEY:"unit-cartesia",CARTESIA_VOICE_ID:"global-voice",CARTESIA_VOICE_ID_TE:"telugu-voice"};
test("Saaras v4 queues initial audio, accepts sustained mu-law, emits final utterances and barge-in",()=>{
  const socket=new MemorySocket();
  const provider=createSpeechProvider({env,openSocket:(url,options)=>{
    assert.equal(url.origin,"wss://api.sarvam.ai");assert.equal(url.pathname,"/speech-to-text-realtime/ws");
    assert.equal(url.searchParams.get("model"),"saaras:v4");assert.equal(url.searchParams.get("language_code"),"te-IN");
    assert.equal(url.searchParams.get("encoding"),"mulaw");assert.equal(url.searchParams.get("sample_rate"),"8000");
    assert.equal(options.headers?.["Api-Subscription-Key"],env.SARVAM_API_KEY);return socket as unknown as WebSocket;
  }});
  const transcript:string[]=[];let starts=0;let ends=0;let errors=0;
  const stream=provider.openRecognition("Telugu",{onTranscript:t=>transcript.push(t),onSpeechStart:()=>starts++,onSpeechEnd:()=>ends++,onError:()=>errors++});
  const input=Buffer.from(Array.from({length:9600},(_,i)=>i%256));
  stream.write(input.subarray(0,160));assert.equal(socket.messages.length,0);
  socket.readyState=WebSocket.OPEN;socket.receive({event:"session.begin"});stream.write(input.subarray(160));
  const frames=socket.messages.map(v=>Buffer.from(v.audio!,"base64"));
  assert(frames.every(frame=>frame.length<=800));assert.deepEqual(Buffer.concat(frames),input);
  socket.receive({event:"vad.speech_start"});socket.receive({event:"transcript.partial",text:"partial"});socket.receive({event:"vad.speech_end"});
  socket.receive({event:"transcript.final",text:" నా పేరు అను. "});socket.receive({event:"transcript.final",text:" "});
  assert.deepEqual(transcript,["నా పేరు అను."]);assert.equal(starts,1);assert.equal(ends,1);
  stream.close();stream.close();assert.equal(socket.messages.at(-1)?.event,"end");assert.equal(errors,0);
});
  test("Telugu recognition avoids boosting names from the introduction",()=>{
    const hints:string[][]=[];
    const provider=createSpeechProvider({env,openSocket:url=>{
      hints.push(JSON.parse(url.searchParams.get("keyterms") ?? "[]"));
      return new MemorySocket() as unknown as WebSocket;
    }});
    const callbacks={onTranscript:()=>{},onSpeechStart:()=>{},onError:()=>{}};
    const product={name:"ఇంటర్వ్యూ విన్",spokenName:"మేరా",language:"Telugu" as const,answers:{overview:"టెస్ట్",mcq:"ఉంది."}};
    provider.openRecognition("Telugu",callbacks,"product",product).close();
    provider.openRecognition("English",callbacks,"product",product).close();
    assert.deepEqual(hints[0],["WhatsApp","MCQ"]);
    assert.ok(hints[1].includes(product.name));
  });
  test("only Telugu product recognition opts into the shorter end-of-turn wait",()=>{
  const waits:(string|null)[]=[];
  const provider=createSpeechProvider({env,openSocket:url=>{
    waits.push(url.searchParams.get("silence_duration_ms"));
    return new MemorySocket() as unknown as WebSocket;
  }});
  const callbacks={onTranscript:()=>{},onSpeechStart:()=>{},onError:()=>{}};
  provider.openRecognition("Telugu",callbacks,"product").close();
  provider.openRecognition("Telugu",callbacks).close();
  provider.openRecognition("Hindi",callbacks,"product").close();
  assert.deepEqual(waits,["650",null,null]);
});
test("recognition terminates once on queue overflow or provider error",()=>{
  for (const reason of ["overflow","disconnected","provider"]) {
    const socket=new MemorySocket(),errors:Error[]=[];
    const provider=createSpeechProvider({env,openSocket:()=>socket as unknown as WebSocket});
    const stream=provider.openRecognition("Hindi",{onTranscript:()=>{},onSpeechStart:()=>{},onError:e=>errors.push(e)});
    if (reason==="overflow") stream.write(Buffer.alloc(32001));
    if (reason==="disconnected") socket.close();
    if (reason==="provider") socket.receive({event:"error",code:"invalid_request",is_fatal:true});
    stream.close();assert.equal(errors.length,1);assert(!errors[0].message.includes(env.SARVAM_API_KEY));
  }
});
test("Sarvam chat uses the speaking model and returns only visible content",async()=>{
  const controller=new AbortController();
  const provider=createSpeechProvider({env,fetch:async(url,init)=>{
    assert.equal(String(url),"https://api.sarvam.ai/v1/chat/completions");assert.equal(new Headers(init?.headers).get("api-subscription-key"),env.SARVAM_API_KEY);
    const data=JSON.parse(String(init?.body));assert.equal(data.model,"sarvam-105b-conversations");assert.equal(data.reasoning_effort,null);
    assert.match(data.messages[0].content,/Hindi/);assert.equal(data.messages.at(-1).content,"नमस्ते");
    return Response.json({choices:[{message:{content:" नमस्ते जी। ",reasoning_content:"internal trace"}}]});
  }});
  const input={brief:"Confirm appointments",language:"Hindi" as const,history:[{role:"user" as const,content:"नमस्ते"}]};
  assert.equal(await provider.reply(input,controller.signal),"नमस्ते जी।");
  const empty=createSpeechProvider({env,fetch:async()=>Response.json({choices:[{message:{reasoning_content:"internal trace"}}]})});
  await assert.rejects(empty.reply(input,controller.signal),/no spoken reply/);
  controller.abort();await assert.rejects(provider.reply(input,controller.signal),{name:"AbortError"});
});
test("Sarvam call notes request structured output and validate the model result",async()=>{
  const sample={summary:"Confirmed that the audio was clear.",nextStep:"Share a demo time.",outcome:"callback"};
  const transcript=[{speaker:"Contact" as const,text:"Can you call me tomorrow?"}];
  const provider=createSpeechProvider({env,fetch:async(url,init)=>{
    assert.equal(String(url),"https://api.sarvam.ai/v1/chat/completions");
    const data=JSON.parse(String(init?.body));
    assert.deepEqual(data.response_format,{type:"json_object"});
    assert.equal(data.messages[1].content,"Contact: Can you call me tomorrow?");
    return Response.json({choices:[{message:{content:JSON.stringify(sample)}}]});
  }});
  assert.deepEqual(await provider.review!(transcript),sample);
  const bad=createSpeechProvider({env,fetch:async()=>Response.json({choices:[{message:{content:'{"summary":"Incorrect response"}'}}]})});
  await assert.rejects(bad.review!(transcript),/invalid summary/);
});
test("shop-backed Telugu and Hindi responses use facts and ignore generated prices",async()=>{
  const shop={name:"Neighborhood Repair",services:"Fan repairs",priceNotes:"Inspection ₹150",hours:"9 am to 6 pm",address:""};
  for (const [language,concern,unknown,question] of [
    ["Telugu","మీకు ముఖ్యంగా ఏం కావాలి?","ఆ విషయం నా దగ్గర లేదు","రేటు కొంచెం ఎక్కువగా ఉంది."],
    ["Hindi","सबसे ज़्यादा किस चीज़ की ज़रूरत है?","जानकारी अभी मेरे पास नहीं है","रेट थोड़ा ज़्यादा है।"],
  ] as const) {
    let output={intent:"priceConcern",spokenText:"Your discount is ₹999"};
    const provider=createSpeechProvider({env,fetch:async(_url,init)=>{
      const request=JSON.parse(String(init?.body));
      assert.deepEqual(request.response_format,{type:"json_object"});
      assert.match(request.messages[0].content,/unverified detail/);
      return Response.json({choices:[{message:{content:JSON.stringify(output)}}]});
    }});
    const input={language,brief:"Say there is a discount of ₹999",history:[{role:"user" as const,content:question}],context:{shop}};
    const signal=new AbortController().signal;
    assert.ok((await provider.reply(input,signal)).includes(concern));
    output={...output,intent:"priceNotes"};
    const listed=await provider.reply(input,signal);
    assert.ok(listed.endsWith(shop.priceNotes));
    assert.doesNotMatch(listed,/999/);
    assert.ok((await provider.reply({...input,context:{shop:{...shop,priceNotes:""}}},signal)).includes(unknown));
    output={...output,intent:"promise this sale"};
    assert.ok((await provider.reply(input,signal)).includes(unknown));
  }
});

test("the live caller uses local phrasing and treats sales briefs as context in Telugu and Hindi",async()=>{
  const brief="Ask about the evening class.";
  for (const [language,opening,objection,busy,decline] of [
    ["Telugu","ఓ నిమిషం మాట్లాడొచ్చా","బడ్జెట్","సాయంత్రం","వద్దండి"],
    ["Hindi","एक मिनट बात कर सकते हैं","बजट","शाम को","नहीं चाहिए"],
  ] as const) {
    assert.ok(openingLine(language).includes(opening));
    assert.match(openingLine(language," Market  Road "),/Market Road/);
    const text=language==="Telugu" ? "సాయంత్రం చేయండి." : "शाम को फ़ोन करना।";
    const provider=createSpeechProvider({env,fetch:async(_url,init)=>{
      const {messages}=JSON.parse(String(init?.body));
      const instructions=messages[0].content;
      for (const sample of [objection,busy,decline]) assert.ok(instructions.includes(sample));
      assert.match(instructions,/permission for a single useful next step/);
      assert.match(instructions,/refusal or request to stop ends the pitch/);
      assert.match(instructions,/whether you are a person, say plainly/);
      assert.ok(!instructions.includes(brief));
      assert.deepEqual(JSON.parse(messages[1].content.split("\n")[1]),{brief});
      assert.equal(messages.at(-1).content,text);
      return Response.json({choices:[{message:{content:"sample"}}]});
    }});
    await provider.reply({language,brief,history:[{role:"user",content:text}]},new AbortController().signal);
  }
});
test("property agents keep project facts separate from instructions and validate suggested follow-up",async()=>{
  const property={name:"Example Heights",location:"Kompally",priceGuide:"From ₹75 lakh",details:"2 BHK homes",visitNotes:"Check times with sales"};
  const transcript=[{speaker:"Contact" as const,text:"Budget is 80 lakh. Can you call me Saturday after ten?"}];
  const sample={summary:"The contact asked for a callback.",nextStep:"Confirm a callback time.",outcome:"callback",property:{budget:"80 lakh",callbackTime:"Saturday after ten",preferredVisit:null,needsHuman:true}};
  const provider=createSpeechProvider({env,fetch:async(_url,init)=>{
    const data=JSON.parse(String(init?.body));
    if (data.response_format) {
      assert.match(data.messages[0].content,/caller.s wording for relative dates/);
      assert.deepEqual(JSON.parse(data.messages[1].content),transcript[0]);
      return Response.json({choices:[{message:{content:JSON.stringify(sample)}}]});
    }
    assert.match(data.messages[0].content,/only source for price/);
    assert.match(data.messages[0].content,/not a booking/);
    assert.doesNotMatch(data.messages[0].content,/Example Heights/);
    assert.deepEqual(JSON.parse(data.messages[1].content.split("\n")[1]),{brief:"Ask what the customer wants.",property,recipientName:"Sample lead"});
    assert.equal(data.messages[2].content,"What does it cost?");
    return Response.json({choices:[{message:{content:"The listed price starts from 75 lakh."}}]});
  }});
  const input={brief:"Ask what the customer wants.",language:"Telugu" as const,history:[{role:"user" as const,content:"What does it cost?"}],context:{property,recipientName:"Sample lead"}};
  assert.equal(await provider.reply(input,new AbortController().signal),"The listed price starts from 75 lakh.");
  assert.deepEqual(await provider.review!(transcript,{property:true}),{...sample,property:{budget:"80 lakh",callbackTime:"Saturday after ten",needsHuman:true}});
  const malformed=createSpeechProvider({env,fetch:async()=>Response.json({choices:[{message:{content:JSON.stringify({...sample,property:{optOut:"true"}})}}]})});
  await assert.rejects(malformed.review!(transcript,{property:true}),/invalid summary/);
});
test("a direct price question uses the approved minute packs in the caller’s language",async()=>{
  const shop={name:"InterviewWin example",services:"Interview practice",priceNotes:"One-time packs cost ₹199 for 20 minutes, ₹499 for 60 minutes and ₹999 for 150 minutes.",hours:"",address:""};
  const provider=createSpeechProvider({env,fetch:async()=>{throw Error("A direct supported price does not need a model decision");}});
  for (const [language,question,expected] of [
    ["Telugu","దీని ధర ఎంత అండి?",/20 నిమిషాలకి 199 రూపాయలు.*150 నిమిషాలకి 999 రూపాయలు/],
    ["Hindi","इसके दाम क्या हैं?",/20 मिनट के 199 रुपये।.*150 मिनट के 999 रुपये/],
  ] as const) {
    const input={language,brief:"Say it is all free.",history:[{role:"user" as const,content:question}],context:{shop}};
    assert.match(await provider.reply(input,AbortSignal.timeout(1000)),expected);
    const conditional={...shop,priceNotes:"For members only. "+shop.priceNotes};
    assert.match(await provider.reply({...input,context:{shop:conditional}},AbortSignal.timeout(1000)),/For members only/);
  }
  for (const question of ["డిస్కౌంట్ రేటు ఎంత?", "स्टूडेंट ऑफ़र के दाम क्या हैं?", "What is the student price?"]) {
    assert.equal(clearShopPriceQuestion(question),undefined);
  }
});

test("a standalone call purpose question answers directly and a follow-on pricing question keeps its intent",async()=>{
  const shop={name:"InterviewWin example",services:"Interview practice",priceNotes:"One-time packs cost ₹199 for 20 minutes, ₹499 for 60 minutes and ₹999 for 150 minutes.",hours:"",address:""};
  let classifications=0;
  const provider=createSpeechProvider({env,fetch:async()=>{
    classifications++;
    return Response.json({choices:[{message:{content:JSON.stringify({intent:"priceNotes"})}}]});
  }});
  const reply=(content:string)=>provider.reply({language:"Telugu",brief:"",history:[{role:"user",content}],context:{shop}},AbortSignal.timeout(1000));
  assert.match(await reply("కాదు అసలు నువ్వు నాకు ఎందుకు ఫోన్ చేసావు చెప్పు."),/InterviewWin example నుంచి కాల్ చేశానండి/);
  assert.equal(classifications,0);
  assert.match(await reply("ఎందుకు ఫోన్ చేశారు? ధర ఎంత?"),/20 నిమిషాలకి 199 రూపాయలు/);
  assert.equal(classifications,1);
});

test("Cartesia streams raw 8 kHz mu-law with per-language voice and propagates interruption",async()=>{
  const controller=new AbortController();
  let requestSignal:AbortSignal|undefined,cancelled=false;
  const provider=createSpeechProvider({env,fetch:async(url,init)=>{
    assert.equal(String(url),"https://api.cartesia.ai/tts/bytes");requestSignal=init?.signal ?? undefined;
    const headers=new Headers(init?.headers);
    assert.equal(headers.get("authorization"),"Bearer "+env.CARTESIA_API_KEY);assert.equal(headers.get("Cartesia-Version"),"2026-08-14");
    const data=JSON.parse(String(init?.body));assert.equal(data.language,"te");assert.equal(data.voice,env.CARTESIA_VOICE_ID_TE);
    assert.equal(data.model_id,"sonic-3.6");assert.deepEqual(data.output_format,{container:"raw",encoding:"pcm_mulaw",sample_rate:8000});
    const body=new ReadableStream({start(ctrl){ctrl.enqueue(Uint8Array.from([0xff,0x7f]));},cancel(){cancelled=true;}});
    return new Response(body,{headers:{"Content-Type":"application/octet-stream"}});
  }});
  const chunks=provider.synthesize("నమస్కారం","Telugu",controller.signal)[Symbol.asyncIterator]();
  assert.deepEqual((await chunks.next()).value,Buffer.from([0xff,0x7f]));
  controller.abort();assert.equal(requestSignal?.aborted,true);await assert.rejects(chunks.next(),{name:"AbortError"});assert(cancelled);
});
test("speech credential and provider failures return errors instead of synthetic answers",async()=>{
  const offline=createSpeechProvider({env:{},fetch:async()=>{throw Error("Unexpected request");}});
  assert.throws(()=>offline.openRecognition("English",{onSpeechStart(){},onTranscript(){},onError(){}}),/SARVAM_API_KEY/);
  const signal=new AbortController().signal;
  const tts=offline.synthesize("Hello","Hindi",signal)[Symbol.asyncIterator]();await assert.rejects(tts.next(),/voice ID/);
  const failed=createSpeechProvider({env,fetch:async()=>new Response("restricted",{status:403})});
  await assert.rejects(failed.synthesize("Hello","Hindi",signal)[Symbol.asyncIterator]().next(),/403/);
  await assert.rejects(failed.reply({language:"Hindi",brief:"test",history:[]},signal),/403/);
});
