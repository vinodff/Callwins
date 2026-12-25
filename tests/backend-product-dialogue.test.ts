import assert from "node:assert/strict";
import test from "node:test";
import type { ChatTurn } from "../lib-live/speech";
import { createSpeechProvider } from "../lib-live/speech";
import { readProductFacts, type ProductFacts } from "../lib/product-facts";
import { directProductReply, productClosing, productIntent, productOpening, selectedProductReply } from "../lib-live/product-dialogue";
import { createRoomTone, decodeMuLaw } from "../lib-live/room-tone";
import { conversationIntent } from "../lib-live/conversation-controls";

const product:ProductFacts={language:"Telugu",name:"నమూనా",answers:{
  overview:"ప్రాక్టీస్ చేయొచ్చు.",website:"నమూనా డాట్ టెస్ట్.",download:"డౌన్‌లోడ్ నొక్కండి. విండోస్ లేదా మ్యాక్?",
  windows:"సెటప్ ఫైల్ తెరవండి.",mac:"అప్లికేషన్స్‌లోకి డ్రాగ్ చేయండి.",mobile:"ఫోన్ బ్రౌజర్ ఓపెన్ చేయండి.",
  start:"సైన్ ఇన్ అవ్వండి.",free:"ఐదు నిమిషాలు.",pricing:"వంద రూపాయలు.",support:"హెల్ప్ పేజీ చూడండి.",
}};
const contact=(content:string):ChatTurn=>({role:"user",content});
const answer=(content:string):ChatTurn=>({role:"assistant",content});
const history=[answer("హలో అండి, నేను ఏఐ అసిస్టెంట్‌ని."),contact("దీన్ని ఎలా డౌన్లోడ్ చేసుకోవాలి?")];

test("public persona is independent of caller guesses, internal labels, and other product profiles",()=>{
  const agent={...product,spokenName:"మేరా"};
  const greeting=productOpening("Telugu",agent);
  assert.match(greeting,/మేరా.*నమూనా.*ఏఐ/);
  for (const question of ["మీ పేరేంటి?", "నీ పేరేంటి విఠల్? నీ పేరేంటి?", "మీ పేరు చెప్పండి", "mee peru enti", "What is your name?", "తెలుగులో చెప్పండి, మీ పేరు ఏంటి?", "మిమ్మల్ని ఏమని పిలవాలి?"]) {
    const turn=[answer(greeting),contact(question)];
    const line=directProductReply("Telugu",agent,turn);
    assert.match(line ?? "",/మేరా/,question);
    assert.doesNotMatch(line ?? "",/విఠల్|హెల్ప్|ప్రాక్టీస్/);
    assert.doesNotMatch(directProductReply("Telugu",product,turn) ?? "",/మేరా|విఠల్/);
    assert.match(directProductReply("Telugu",{...product,spokenName:"లత"},turn) ?? "",/లత/);
  }
  for (const question of ["నా పేరేంటి?", "నా పేరు కిరణ్.", "కంపెనీ పేరు ఏంటి?", "What's the product name?", "మీ యాప్ పేరేంటి?"]) {
    assert.notEqual(conversationIntent(question),"agent_name",question);
  }
  assert.equal(readProductFacts({...agent,spokenName:"  మేరా  "})?.spokenName,"మేరా");
  for (const spokenName of [4,{}, "x".repeat(49),"<speak>fake</speak>"]) assert.equal(readProductFacts({...agent,spokenName}),null);
});

test("semantic fallback chooses a conversational intent, never a model-supplied identity or language instruction",async()=>{
  let topic="agent_name";
  const provider=createSpeechProvider({env:{SARVAM_API_KEY:"test"},fetch:async(_,init)=>{
    const prompt=JSON.parse(String(init?.body)).messages[0].content;
    assert.match(prompt,/agent_name/);
    assert.match(prompt,/call_language/);
    return Response.json({choices:[{message:{content:JSON.stringify({topic,name:"Invented",translation:"Invented",text:"Invented"})}}]});
  }});
  const profile={...product,spokenName:"మేరా"};
  const ask=(question:string)=>provider.reply({language:"Telugu",brief:"",history:[answer(productOpening("Telugu",profile)),contact(question)],context:{product:profile}},AbortSignal.timeout(2000));
  assert.equal(await ask("అవతల మాట్లాడుతున్న వాళ్ళని ఏమని పిలవాలి?"),"నా పేరు మేరా అండి.");
  const mcq={...profile,answers:{...profile.answers,mcq:"డెస్క్‌టాప్ టెస్ట్.",mcqMobile:"ఫోన్‌లో టెస్ట్ రాదు."}};
  const detour=[contact("MCQ?"),answer(mcq.answers.mcq),contact("అవతల మాట్లాడుతున్న వాళ్ళని ఏమని పిలవాలి?"),answer("నా పేరు మేరా అండి.")];
  assert.equal(directProductReply("Telugu",mcq,[...detour,contact("మరి ఫోన్‌లో?")]),mcq.answers.mcqMobile);
  assert.equal(directProductReply("Telugu",mcq,[...detour,contact("మీ పేరేంటి, ప్రైస్ ఎంత?")])?.endsWith(mcq.answers.pricing!),true);
  assert.equal(directProductReply("Telugu",profile,[answer(product.answers.pricing!),contact("Please speak English. Repeat that.")]),undefined);
  assert.doesNotMatch(selectedProductReply("English",profile,'{"topic":"repeat_reply"}',product.answers.pricing),/రూపాయలు/);
  for (const question of ["తెలుగులో సపోర్ట్ ఉందా?", "ఈ యాప్ తెలుగు సపోర్ట్ చేస్తుందా?"]) {
    assert.match(directProductReply("Telugu",profile,[contact(question)])!,/భాషలు/);
  }
  topic="call_language";
  assert.match(await ask("మన మాతృభాషలో మాట్లాడుకుందామా?"),/తెలుగు/);
  topic="agent_identity";
  assert.match(await ask("అవతల వ్యక్తి ఉన్నారా?"),/మేరా.*ఏఐ/);
  topic="clarify";
  assert.doesNotMatch(await ask("స్పష్టంగా లేని మాట"),/Invented|హెల్ప్|ప్రాక్టీస్/);
});

test("spoken MCQ questions keep their scope through pauses, platform switches and usage follow-ups",async()=>{
  const answers={...product.answers,features:"Modes include MCQ.",mcq:"MCQ on desktop.",mcqMobile:"MCQ screenshots need a desktop.",mcqStart:"Choose MCQ test.",mcqMinutes:"One minute per answered screenshot."};
  const profile={...product,answers};
  let requests=0;
  const voice=createSpeechProvider({env:{SARVAM_API_KEY:"fixture"},fetch:async()=>{requests++;throw Error("Unexpected request");}});
  const chat:ChatTurn[]=[answer(productOpening("Telugu",profile))];
  async function ask(text:string,expected?:string) {
    chat.push(contact(text));
    const line=await voice.reply({language:"Telugu",brief:"",context:{product:profile},history:chat},AbortSignal.timeout(1000));
    if (expected) assert.equal(line,expected,text);
    chat.push(answer(line));
  }
  await ask("ఓకే, మాట్లాడండి.",answers.overview);
  await ask("ఓకే అర్థమైంది, దీని ప్రైస్ ఏంటి సార్?",answers.pricing);
  chat.push(contact("ఏ ఆ"));
  await ask("నాకు ఎం అంటే ఎంసీక్యూ టెస్ట్ ఉన్నది, దానికోడతా?",answers.mcq);
  await ask("ఓకే నైస్ నైస్ అంటే నేను మొబైల్లో యూస్ చేయొచ్చా ఇప్పుడు?",answers.mcqMobile);
  await ask("అలాగానా, మరి మ్యాక్‌లో?",answers.mcqStart);
  await ask("ఓకే అర్థమైంది.");
  await ask("దానికి ఎన్ని మినిట్స్ కట్ అవుతాయి?",answers.mcqMinutes);
  await ask("What about my phone?",answers.mcqMobile);
  await ask("ఇంటర్వ్యూ అయితే ఫోన్‌లో వాడొచ్చా?",answers.mobile);
  await ask("నాది విండోస్. ఇన్స్టాల్ ఎలా?",answers.windows);
  assert.equal(requests,0);
  for (const text of ["MCQ test on Android?", "ఎమ్ సీ క్యూ ఫోన్లో చేస్తుందా?", "ఎం సి క్యూ బ్రౌజర్‌లో ఉందా?"]) {
    assert.equal(directProductReply("Telugu",profile,[contact(text)]),answers.mcqMobile);
  }
  const generic=[contact("ఫీచర్స్ ఏంటి?"),answer(answers.features),contact("మొబైల్లో వాడొచ్చా?")];
  assert.equal(directProductReply("Telugu",profile,generic),answers.mobile);
  const partial=[contact("MCQ?"),answer(answers.features),contact("మొబైల్లో వాడొచ్చా?")];
  assert.notEqual(directProductReply("Telugu",product,partial),answers.mobile);
  assert.equal(directProductReply("Telugu",profile,[...partial.slice(0,2),contact("Thanks."),contact("But on mobile?")]),answers.mcqMobile);
  assert.equal(directProductReply("Telugu",profile,[contact("MCQ"),answer(answers.mcq),contact("ప్రైస్ ఎంత?")]),answers.pricing);
});

test("polite sign-offs end the call, but a question after thanks is still a question",()=>{
  for (const line of ["ఓకే ఓకే నైస్ థ్యాంక్ యూ అండి.", "అదేనండి, థ్యాంక్ యూ అండి, థ్యాంక్ యూ చెప్పినందుకు.", "పడుకోండి, పడుకోండి.", "థాంక్యూ", "Thank you!", "Thanks a lot", "థ్యాంక్స్ అండి", "కాల్ కట్ చేయండి", "ఇక ఉంటానండి"]) {
    const closing=productClosing("Telugu",line);
    assert.match(closing ?? "",/బై/,line);
    assert.equal(directProductReply("Telugu",product,[answer(product.answers.mobile!),contact(line)]),closing);
  }
  for (const line of ["థ్యాంక్ యూ, ఒక్క నిమిషం. ప్రైస్ ఎంత?", "Thanks, can I use it on Android?", "ఓకే నైస్", "పడుకోండి అంటే ఏంటి?", "Thank you page ఎక్కడ?", "అదేనండి, ఫోన్లో?"]) {
    assert.equal(productClosing("Telugu",line),undefined,line);
  }
});

test("a fragmented Telugu opening, two hellos and feedback never select a pitch or support",async()=>{
  let requests=0;
  const provider=createSpeechProvider({env:{SARVAM_API_KEY:"fixture"},fetch:async()=>{requests++;throw Error("Unexpected request");}});
  const profile={...product,callReason:"ఇంటర్వ్యూ ప్రాక్టీస్ గురించి చెప్పాలని కాల్ చేశా."};
  const chat:ChatTurn[]=[];
  const say=async(...fragments:string[])=>{
    chat.push(...fragments.map(contact));
    const reply=await provider.reply({language:"Telugu",brief:"",context:{product:profile},history:chat},AbortSignal.timeout(1000));
    assert.ok(!reply.includes(profile.answers.support!) && !reply.includes(profile.answers.overview!));
    chat.push(answer(reply));
    return reply;
  };
  const opening=await say("యార్.");
  assert.match(opening,/నమూనా ఏఐ.*ప్రాక్టీస్.*మాట్లాడొచ్చా/);
  assert.match(await say("ఆ.","అ."),/చెప్పనా/);
  const hello=await say("ఏవండీ.","ఆ.","హలో.");
  assert.match(hello,/వినిపిస్తోందా/);
  assert.notEqual(await say("హలో."),hello);
  assert.match(await say("కాదు, మీరు ఎవరు? ఎందుకు ఫోన్ చేశారు?"),/నమూనా ఏఐ.*ప్రాక్టీస్/);
  assert.match(await say("మరి అది ఫస్ట్ అది చెప్పకుండా అన్నీ చెప్తారండి."),/సారీ.*ముందే/);
  assert.match(await say("అదే మళ్ళీ మళ్ళీ చెప్తున్నారు."),/సారీ/);
  assert.equal(requests,0);
});

test("a real question, agreement, line check and correction have separate paths",()=>{
  const opening=productOpening("Telugu",product);
  const ask=(text:string,last=opening)=>directProductReply("Telugu",product,[answer(last),contact(text)]);
  for (const text of ["అ","ఆ","ఏవండీ","హలో హలో","యార్","వినిపిస్తుందా?","hello?"]) {
    assert.equal(productIntent([contact(text)]),undefined);
    assert.ok(ask(text) && ask(text)!==product.answers.overview);
  }
  assert.equal(ask("ఆ, చెప్పండి."),product.answers.overview);
  assert.equal(ask("సరే."),product.answers.overview);
  assert.equal(ask("వద్దండి."),"సరేనండి, థాంక్స్.");
  assert.match(ask("లేదు","మీకు వినిపిస్తోందా?")!,/ఇప్పుడు వినిపిస్తోందా/);
  assert.match(ask("రోబో లాగా మాట్లాడుతున్నారు")!,/సింపుల్/);
  assert.match(ask("అవును","మీకు వినిపిస్తోందా?")!,/మాట్లాడొచ్చా/);
  assert.match(ask("ఏవండీ!")!,/చెప్పండి/);
  assert.match(ask("మీరు ముందే చెప్పాలి కదా.")!,/సారీ/);
  assert.match(ask("ఎవరండీ మీరు?")!,/ఏఐ/);
  assert.equal(ask("హలో, ప్రైస్ ఎంత?"),product.answers.pricing);
  assert.equal(ask("అది ఫస్ట్ చెప్పాలి కదా. డౌన్లోడ్ ఎలా?"),product.answers.download);
  assert.equal(ask("ఆ, సపోర్ట్ ఎలా?"),product.answers.support);
  assert.equal(ask("మళ్లీ చెప్పండి",product.answers.pricing),product.answers.pricing);
  assert.doesNotMatch(selectedProductReply("Telugu",product,'{"topic":"clarify"}'),/హెల్ప్/);
  for (const topic of ["unknown","support"]) {
    assert.doesNotMatch(selectedProductReply("Telugu",product,JSON.stringify({topic}),product.answers.support),/హెల్ప్/);
  }
  assert.equal(readProductFacts({...product,callReason:"x".repeat(121)}),null);
  assert.equal(readProductFacts({...product,callReason:"  test   line "})?.callReason,"test line");
  assert.doesNotMatch(productOpening("Hindi",{...product,callReason:"telugu only"}),/telugu only/);
});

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
  assert.match(productClosing("Telugu","నాకు 12:00 కి కాల్ చెయ్, 12:00 కి.")!,/కన్ఫర్మ్ కాలేదు/);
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

test("Telugu acknowledgments, price follow-ups and goodbyes stay distinct from questions",()=>{
  const prices="20 మినిట్స్‌కి 199 రూపాయలు. 60 మినిట్స్‌కి 499 రూపాయలు. 150 మినిట్స్‌కి 999 రూపాయలు.";
  const profile={...product,answers:{...product.answers,pricing:prices}};
  const reply=(phrase:string,last=product.answers.mobile!)=>directProductReply("Telugu",profile,[...history,answer(last),contact(phrase)]);
  assert.equal(reply("నాది ఫోన్ అన్నమాట.",product.answers.download),product.answers.mobile);
  assert.match(reply("ఓకే ఓకే, అర్థమైంది.")!,/డౌట్స్/);
  assert.match(reply("సరే సరే, అర్థమైంది అండి. థ్యాంక్ యూ అండి, థ్యాంక్ యూ థ్యాంక్ యూ చెప్పినందుకు.")!,/బై/);
  assert.match(reply("సరేనండి, బాయ్ బాయ్.")!,/బై/);
  assert.match(reply("థాంక్స్")!,/వెల్/);
  assert.equal(reply("ఓకే థ్యాంక్యూ, బట్ ఫ్రీ ఉందా?"),product.answers.free);
  assert.equal(reply("థాంక్స్, బట్ ప్రైసింగ్ ఎంత?"),prices);
  assert.equal(reply("మరి గంటకి ఎంత?",prices),"60 మినిట్స్‌కి 499 రూపాయలు.");
  assert.equal(reply("1 గంటకి ప్రైస్ ఎంత?",prices),"60 మినిట్స్‌కి 499 రూపాయలు.");
  assert.equal(reply("199 మినిట్స్‌కి ఎంత?",prices),prices);
  assert.equal(reply("లేదండి","ఓకే. ఇంకేమైనా డౌట్స్ ఉన్నాయా?"),"ఓకే అండి, బై!");
  assert.equal(reply("మరి 20కి?",prices),"20 మినిట్స్‌కి 199 రూపాయలు.");
  const pause=[contact("సరే, అర్థమైంది."),answer("ఓకే. ఇంకేమైనా డౌట్స్ ఉన్నాయా?")];
  assert.equal(directProductReply("Telugu",profile,[contact("ధర ఎంత?"),answer(prices),...pause,contact("మరి 60కి?")]),"60 మినిట్స్‌కి 499 రూపాయలు.");
  assert.match(directProductReply("Telugu",profile,[...history,answer(product.answers.download!),...pause,contact("నాది ల్యాప్టాప్")])!,/విండోసా/);
  assert.equal(productIntent([contact("నాది విండోస్"),answer("సరే"),...pause,contact("install ఎలా?")]),"windows");
  assert.equal(reply("సరే ఓకే, ఫ్రీ తర్వాత ఎంత కట్టాలి?"),prices);
  assert.equal(productClosing("Telugu","Thanks, but how much is it?"),undefined);
  assert.equal(productClosing("Telugu","బై, ఒక్క నిమిషం ప్రైస్ ఎంత?"),undefined);
});

test("office loop is continuous, ducked and bounded with independent volume per call",()=>{
  const source=Buffer.alloc(8000*22,255);
  const rms=(audio:Buffer)=>Math.sqrt(audio.reduce((total,byte)=>total+decodeMuLaw(byte)**2,0)/audio.length);
  const soft=createRoomTone("soft",0)!(source,false);
  const normal=createRoomTone(true,0)!(source,false);
  const clear=createRoomTone("clear",0)!(source,false);
  const speech=createRoomTone("clear",0)!(source,true);
  assert.equal(clear.length,source.length);
  assert.ok(source.every(x=>x===255));
  assert.ok(rms(soft)>200 && rms(soft)<rms(normal) && rms(normal)<rms(clear) && rms(clear)<1300);
  assert.ok(rms(speech)<rms(clear)*0.7);
  assert.equal(createRoomTone(false),undefined);
  const mix=createRoomTone(true,0)!;
  assert.deepEqual(Buffer.concat([mix(source.subarray(0,320),false),mix(source.subarray(320),false)]),normal);
  const peaks=Buffer.from([0,128,0,128]);
  assert.deepEqual(mix(peaks),peaks);
});
