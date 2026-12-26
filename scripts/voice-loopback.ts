// A transport smoke test using ONLY synthetic utterances. This spends
// speech-provider credits. It never imports a carrier, address book or CRM.
import { setTimeout as delay } from "node:timers/promises";
import { createSpeechProvider, type ChatTurn } from "../lib-live/speech";
import { productClosing, productOpening, rememberAnswer, type ProductMemory } from "../lib-live/product-dialogue";
import { createCallFollowupDialogue } from "../lib-live/call-followup";
import type { ProductFacts } from "../lib/product-facts";

const product:ProductFacts={name:"ఇంటర్వ్యూ విన్",spokenName:"మేరా",language:"Telugu",answers:{
  overview:"ఇంటర్వ్యూ ప్రాక్టీస్ చేయొచ్చు.",
  pricing:"20 మినిట్స్‌కి 199 రూపాయలు. 60 మినిట్స్‌కి 499 రూపాయలు. 150 మినిట్స్‌కి 999 రూపాయలు.",
  windows:"విండోస్ ఫైల్ ఓపెన్ చేయండి.",website:"ఇంటర్వ్యూ విన్ డాట్ లైవ్.",
}};
const speech=createSpeechProvider();
const cases:[string,RegExp][]=[
  ["తెలుగులో మాట్లాడండి.",/తెలుగు/],
  ["మీ పేరేంటండి?",/మేరా/],
  ["మీ యాప్ ప్రైస్ ఎంత?",/199.*499/],
  ["మరి అరవై మినిట్స్‌కి?",/^60 .*499/],
  ["కాదు, ఇరవై మినిట్స్‌కి.",/^20 .*199/],
  ["విండోస్‌లో ఎలా ఇన్‌స్టాల్ చేయాలి?",/విండోస్/],
  ["నాకు వాట్సాప్‌లో డీటెయిల్స్ పంపండి.",/ఈ నంబర్/],
  ["వద్దండి, థాంక్యూ, బై.",/బై|థాంక్స్/],
];
async function recognize(phrase:string){
  const question=[];
  for await (const frame of speech.synthesize(phrase,"Telugu",AbortSignal.timeout(10000),"conversational")) question.push(frame);
  const input=Buffer.concat([Buffer.alloc(2400,255),...question]);
  const controller=new AbortController();
  let text="",ended=0,error:Error|undefined;
  const rec=speech.openRecognition("Telugu",{
    onSpeechStart(){},onSpeechEnd(){ended=Date.now();},onTranscript(value){text=value;},
    onError(reason){error=reason;},
  },"product",product);
  const at=Date.now();
  try {
    for(let offset=0;offset<input.length+40000 && !text && !error;offset+=800){
      const chunk=Buffer.alloc(800,255);
      if(offset<input.length) input.copy(chunk,0,offset,offset+800);
      rec.write(chunk);
      await delay(Math.max(0,at+(offset+800)/8-Date.now()),undefined,{signal:controller.signal});
    }
  } finally {rec.close();controller.abort();}
  if(error) throw error;
  if(!text) throw Error("No final transcript");
  return {text,finalize:Date.now()-(at+input.length/8),vad:ended ? ended-(at+input.length/8):undefined};
}
async function run(){
  if(process.argv[2]!=="--synthetic") throw Error("Use --synthetic to run metered speech tests.");
  const memory:ProductMemory={clarifications:0};
  const history:ChatTurn[]=[{role:"assistant",content:productOpening("Telugu",product)}];
  const actions=createCallFollowupDialogue("Telugu",{token:"fixture",whatsapp:true,visits:false},async()=>({status:"blocked"}));
  let passed=0;
  for(const [q,match] of cases){
    const {text,finalize,vad}=await recognize(q);
    history.push({role:"user",content:text});
    const start=Date.now();
    const signal=AbortSignal.timeout(11000);
    const closing=productClosing("Telugu",text,history.at(-2)?.content);
    if (closing) actions?.clear();
    const next=closing ? undefined : await actions?.(text,signal);
    const answer=closing || next?.text || await speech.reply({language:"Telugu",history,context:{product,memory},brief:""},signal);
    let first=0;
    for await(const frame of speech.synthesize(answer,"Telugu",signal,"conversational")) if(!first && frame.length) first=Date.now()-start;
    if (!first) throw Error("No response audio");
    if (!next) rememberAnswer(memory,product,text,answer);
    history.push({role:"assistant",content:answer,actionReply:!!next});
    next?.heard?.();
    const ok=match.test(answer);
    if(ok) passed++;
    console.log(JSON.stringify({ok,q,text,answer,vad,finalize,first,estimatedMs:first+finalize}));
  }
  console.log("Synthetic checks",passed,"/",cases.length);
  if(passed!==cases.length) process.exitCode=1;
}
void run().catch(error=>{console.error(error.message);process.exitCode=1;});
