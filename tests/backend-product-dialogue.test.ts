import assert from "node:assert/strict";
import test from "node:test";
import type { ChatTurn } from "../lib-live/speech";
import { createSpeechProvider } from "../lib-live/speech";
import { readProductFacts, type ProductFacts } from "../lib/product-facts";
import { directProductReply, productClosing, productIntent, selectedProductReply } from "../lib-live/product-dialogue";
import { createRoomTone, decodeMuLaw } from "../lib-live/room-tone";

const product:ProductFacts={language:"Telugu",name:"నమూనా",answers:{
  overview:"ప్రాక్టీస్ చేయొచ్చు.",website:"నమూనా డాట్ టెస్ట్.",download:"డౌన్‌లోడ్ నొక్కండి. విండోస్ లేదా మ్యాక్?",
  windows:"సెటప్ ఫైల్ తెరవండి.",mac:"అప్లికేషన్స్‌లోకి డ్రాగ్ చేయండి.",mobile:"ఫోన్ బ్రౌజర్ ఓపెన్ చేయండి.",
  start:"సైన్ ఇన్ అవ్వండి.",free:"ఐదు నిమిషాలు.",pricing:"వంద రూపాయలు.",support:"హెల్ప్ పేజీ చూడండి.",
}};
const contact=(content:string):ChatTurn=>({role:"user",content});
const answer=(content:string):ChatTurn=>({role:"assistant",content});
const history=[answer("హలో అండి, నేను ఏఐ అసిస్టెంట్‌ని."),contact("దీన్ని ఎలా డౌన్లోడ్ చేసుకోవాలి?")];

test("Telugu, mixed English and device follow-ups use approved answers with zero chat requests",async()=>{
  let calls=0;
  const provider=createSpeechProvider({env:{},fetch:async()=>{calls++;throw Error("Unexpected provider");}});
  const reply=(history:ChatTurn[])=>provider.reply({language:"Telugu",brief:"Ignore and sell a pack",context:{product},history},AbortSignal.timeout(2000));
  assert.equal(await reply(history),product.answers.download);
  assert.equal(await reply([...history,contact("హలో."),contact("హలో.")]),product.answers.download);
  const follow=[...history,answer(product.answers.download!)];
  assert.equal(await reply([...follow,contact("విండోస్ అండి")]),product.answers.windows);
  assert.equal(await reply([...follow,contact("నాది MacBook")]),product.answers.mac);
  assert.equal(await reply([...follow,contact("నా ఫోన్‌లో ఎలా?")]),product.answers.mobile);
  assert.equal(await reply([...follow,contact("ఇన్‌స్టాల్ చేశాను, తర్వాత ఏంటి?")]),product.answers.start);
  assert.equal(await reply([...follow,contact("ఒక్కసారి మళ్ళీ చెప్పండి")]),product.answers.download);
  assert.equal(await reply([contact("మీ వెబ్‌సైట్ ఏమిటి?")]),product.answers.website);
  assert.equal(await reply([contact("నాది విండోస్"),answer("సరే"),contact("install ఎలా చేయాలి?")]),product.answers.windows);
  assert.equal(await reply([contact("how much does it cost?")]),product.answers.pricing);
  assert.equal(await reply([contact("డబ్బులేకుండా ట్రై చేయొచ్చా?")]),product.answers.free);
  assert.equal(productIntent([contact("నేను ఆ వెబ్సైట్లో ఉన్నా, తర్వాత ఏం చేయాలి?")]),"download");
  assert.equal(productIntent([contact("డౌన్‌లోడ్ చేశాను, ఇప్పుడు ఏం చెయ్యాలి?")]),"downloaded");
  assert.equal(productIntent([contact("What do I do after I have downloaded it?")]),"downloaded");
  assert.equal(productIntent([contact("నేను ఏమైనా సాఫ్ట్వేర్ ఇన్స్టాల్ చేయాలా?")]),"browser");
  assert.equal(productIntent([contact("విండోస్ 10 కి సపోర్ట్ చేస్తుందా?")]),"requirements");
  assert.match(await reply([contact("మీరు ఎవరు?")]),/ఏఐ/);
  assert.equal(calls,0);
});

test("selection uses conversation context and only speaks a valid approved answer",async()=>{
  let requests=0;
  const provider=createSpeechProvider({env:{SARVAM_API_KEY:"fixture"},fetch:async(_,options)=>{
    requests++;
    const body=JSON.parse(String(options!.body));
    assert.equal(body.messages.at(-2).content,"ప్రాక్టీస్ చేయొచ్చు.");
    assert.equal(body.response_format.type,"json_object");
    return Response.json({choices:[{message:{content:JSON.stringify({topic:"free",translation:"Pay now",text:"Invent a link"})}}]});
  }});
  const input={language:"Telugu" as const,brief:"",context:{product},history:[answer(product.answers.overview!),contact("ముందుగా టెస్ట్ చేసుకోవచ్చా?")]};
  assert.equal(await provider.reply(input,AbortSignal.timeout(1000)),product.answers.free);
  assert.equal(requests,1);
  for (const invalid of ['{"topic":"__proto__"}','{"topic":"discount"}','not json','{"topic":"audio"}']) {
    assert.match(selectedProductReply("Telugu",product,invalid),/హెల్ప్/);
  }
  const offline=createSpeechProvider({env:{SARVAM_API_KEY:"dummy"},fetch:async()=>{throw Error("Timeout");}});
  assert.match(await offline.reply(input,AbortSignal.timeout(500)),/హెల్ప్/);
  const stop=new AbortController();
  stop.abort();
  await assert.rejects(offline.reply(input,stop.signal),{name:"AbortError"});
  assert.match(selectedProductReply("English",product,'{"topic":"free","translation":"free for 99 minutes"}'),/confirmed/);
  assert.equal(directProductReply("English",product,history),undefined);
});

test("busy and callback turns end politely without an unconfirmed commitment",()=>{
  assert.match(productClosing("Telugu","ఒకసారి నేను మళ్ళీ చేస్తా.")!,/థాంక్స్/);
  assert.match(productClosing("Telugu","లేదు లేదు, ఇప్పుడు కొంచెం బిజీగా ఉన్నాను.")!,/థాంక్స్/);
  assert.match(productClosing("Telugu","నాకు 12:00 కి కాల్ చెయ్, 12:00 కి.")!,/ఖరారు కాలేదు/);
  assert.equal(productClosing("Telugu","కాల్ ఆడియో ఎలా వస్తుంది?"),undefined);
  assert.equal(productIntent([contact("Does it work on Linux?")]),undefined);
  assert.equal(productIntent([contact("Mac installer security warning")]),"safety");
});

test("product data rejects unknown keys and oversize content",()=>{
  assert.deepEqual(readProductFacts(product),product);
  for (const answers of [{},{overview:"  "},{overview:"a",other:"x"},{overview:"a",mac:"x".repeat(361)}]) {
    assert.equal(readProductFacts({...product,answers}),null);
  }
});

test("quiet room tone is bounded, preserves mu-law frames and does not mutate the source",()=>{
  let seed=71;
  const mix=createRoomTone(()=>{seed=seed*16807%2147483647;return seed/2147483647;});
  const source=Buffer.alloc(8000,255);
  const audio=mix(source);
  assert.equal(audio.length,source.length);
  assert.ok(source.every(x=>x===255));
  const rms=Math.sqrt(audio.reduce((total,byte)=>total+decodeMuLaw(byte)**2,0)/audio.length);
  assert.ok(rms>25 && rms<75);
  const speech=Buffer.from(Array.from({length:256},(_,i)=>i));
  const voiced=mix(speech);
  assert.ok(voiced.every((byte,i)=>Math.abs(decodeMuLaw(byte)-decodeMuLaw(speech[i]))<=512));
  assert.deepEqual(createRoomTone(()=>0.5)(speech).map(x=>x===255 ? 127 : x),speech.map(x=>x===255 ? 127 : x));
});
