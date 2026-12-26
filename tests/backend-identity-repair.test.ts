import assert from "node:assert/strict";
import test from "node:test";
import type { ProductFacts } from "../lib/product-facts";
import { conversationIntent } from "../lib-live/conversation-controls";
import { directProductReply, productOpening, selectedProductReply } from "../lib-live/product-dialogue";
import { createSpeechProvider, type ChatTurn } from "../lib-live/speech";

const prices="20 మినిట్స్‌కి 199 రూపాయలు. 60 మినిట్స్‌కి 499 రూపాయలు. 150 మినిట్స్‌కి 999 రూపాయలు.";
const product:ProductFacts={name:"నమూనా",spokenName:"మేరా",language:"Telugu",answers:{
  overview:"టెస్ట్ ప్రాక్టీస్ చేయొచ్చు.",pricing:prices,support:"హెల్ప్ పేజీ చూడండి.",
}};
const caller=(content:string):ChatTurn=>({role:"user",content});
const played=(content:string):ChatTurn=>({role:"assistant",content});
const opening=productOpening("Telugu",product);

test("a spurious classifier cannot give a price, pitch, support script or fake delivery",()=>{
  for(const topic of ["overview","pricing","support"]) {
    const text=selectedProductReply("Telugu",product,JSON.stringify({topic}),opening,[caller("అక్కడి సంగతి ఏమిటి?")]);
    assert.doesNotMatch(text,/199|హెల్ప్|టెస్ట్ ప్రాక్టీస్/);
  }
  const guessed=JSON.stringify({topic:"overview",translation:"I sent the WhatsApp message."});
  assert.doesNotMatch(selectedProductReply("English",product,guessed),/sent|WhatsApp/i);
  assert.doesNotMatch(selectedProductReply("Telugu",product,'{"topic":"excerpt_0"}',undefined,[],[
    {text:"Your message was delivered."},
  ]),/delivered/);
});

test("a broken speech turn and an incomplete quantity question preserve the last price discussion",async()=>{
  let requests=0;
  const voice=createSpeechProvider({env:{SARVAM_API_KEY:"fixture"},fetch:async()=>{
    requests++;
    return Response.json({choices:[{message:{content:'{"topic":"agent_identity"}'}}]});
  }});
  const history=[played(opening),caller("మాట్లాడొచ్చు."),played(product.answers.overview!),caller("ఓకే చెప్పండి."),caller("ఆ.")];
  async function say(text:string) {
    history.push(caller(text));
    const line=await voice.reply({language:"Telugu",brief:"",context:{product},history},AbortSignal.timeout(2000));
    assert.doesNotMatch(line,/మేరా|నమూనా|హెల్ప్/);
    history.push(played(line));
    return line;
  }
  assert.equal(await say("ఏమి గురించి అడగండి, ప్రైస్ ఎంత?"),prices);
  assert.match(await say("ఏంటి, నీతో మాట్లాడతాగా?"),/వింటున్నా/);
  assert.match(await say("మీరు ఇక్కడ ఉన్నారండి ఎంత?"),/ఎన్ని మినిట్స్/);
  assert.equal(await say("60కి?"),"60 మినిట్స్‌కి 499 రూపాయలు.");
  assert.equal(await say("మరి 20 మినిట్స్‌కి?"),"20 మినిట్స్‌కి 199 రూపాయలు.");
  assert.equal(requests,0);
});

test("a played action response never takes over the prior product topic",()=>{
  const history:ChatTurn[]=[
    played(opening),caller("ప్రైస్ ఎంత?"),played(prices),
    caller("నాకు డీటెయిల్స్ వాట్సాప్లో పెడతావా ఒకసారి?"),
    {...played("ఈ నంబర్‌కేనా?"),actionReply:true},
    caller("అవును, పంపండి."),{...played("రిక్వెస్ట్ తీసుకుంది."),actionReply:true},
    caller("మరి 60కి?"),
  ];
  assert.equal(directProductReply("Telugu",product,history),"60 మినిట్స్‌కి 499 రూపాయలు.");
  const mcqProduct={...product,answers:{...product.answers,mcq:"టెస్ట్ మోడ్.",mcqMobile:"డెస్క్‌టాప్ కావాలి."}};
  assert.equal(directProductReply("Telugu",mcqProduct,[
    caller("MCQ?"),played(mcqProduct.answers.mcq),...history.slice(3,-1),caller("ఫోన్‌లో?"),
  ]),mcqProduct.answers.mcqMobile);
});

test("a classifier prediction alone cannot reintroduce the speaker or replay the greeting",async()=>{
  let prediction="agent_name",requests=0;
  const voice=createSpeechProvider({env:{SARVAM_API_KEY:"fixture"},fetch:async()=>{
    requests++;
    return Response.json({choices:[{message:{content:JSON.stringify({topic:prediction})}}]});
  }});
  for (prediction of ["agent_name","agent_identity","call_reason","repeat_reply"]) {
    for (const text of ["ఇప్పుడు అక్కడ మీరు అది అదేనా?", "Wait the other thing over there?", "वो वाला वहाँ रहेगा?"]) {
      const history=[caller("మీరు ఎవరు?"),played(opening),caller(text)];
      const reply=await voice.reply({language:"Telugu",brief:"",context:{product},history},AbortSignal.timeout(2000));
      assert.match(reply,/ఇంకోసారి/);
      assert.doesNotMatch(reply,/మేరా|హెల్ప్|నమూనా/);
    }
  }
  assert.equal(requests,12);
});

test("explicit identity and repeat requests work without looping through the full introduction",()=>{
  const ask=(q:string,last=opening)=>directProductReply("Telugu",product,[played(last),caller(q)])!;
  const first=ask("మీ పేరేంటి?");
  const second=ask("మళ్లీ మీ పేరు చెప్పండి.",first);
  assert.match(second,/మేరా/);
  assert.doesNotMatch(second,/నమూనా|ఏఐ/);
  assert.notEqual(first,second);
  assert.match(ask("మీరు మనిషా లేక రోబోనా?"),/ఏఐ/);
  assert.match(ask("ఎవరు మాట్లాడుతున్నారు?"),/ఏఐ/);
  assert.equal(ask("మళ్ళీ చెప్పండి",prices),prices);
  const check=ask("హలో?");
  assert.doesNotMatch(ask("హలో?",check),/మేరా|నమూనా/);
  for (const q of ["ఈ టూల్ ఎవరు వాడొచ్చు?", "Who is this for?", "I want to speak to a human", "మీ పేరు అడగలేదు", "రోబో కోర్సు ఉందా?"]) {
    assert.equal(conversationIntent(q),undefined,q);
  }
});

test("semantic recognition supports indirect questions but rejects guesses on unrelated names or objects",()=>{
  const route=(topic:string,text:string)=>selectedProductReply("Telugu",product,JSON.stringify({topic}),opening,[played(opening),caller(text)]);
  assert.match(route("agent_name","How should I address you?"),/మేరా/);
  assert.match(route("agent_identity","అవతల వ్యక్తి ఉన్నారా?"),/ఏఐ/);
  assert.match(route("agent_name","आपको किस नाम से बुलाऊँ?"),/మేరా/);
  for (const text of ["నా పేరు ఏంటి?", "యాప్ పేరేంటి?", "Can I change my name?", "कंपनी का नाम क्या है?"]) {
    assert.doesNotMatch(route("agent_name",text),/మేరా/);
  }
  assert.doesNotMatch(route("agent_identity","I want to speak to a human"),/మేరా/);
  assert.doesNotMatch(route("call_reason","Where can I find a job?"),/మేరా/);
});
