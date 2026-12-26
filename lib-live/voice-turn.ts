import type { Language } from "../lib/types";
import type { ProductFacts } from "../lib/product-facts";
import { normalizeSpeech } from "./conversation-controls";
import { blockedKnowledgeQuestion, emptyKnowledge, type KnowledgeResult } from "./knowledge-policy";
import { answerKnowledge } from "./knowledge-search";

export type VoiceLookup=(question:string)=>Promise<KnowledgeResult>;

export function unavailableLookup(product:ProductFacts):VoiceLookup {
  return async question=>answerKnowledge(emptyKnowledge(),product,question,true);
}

export async function liveFacts(lookup:VoiceLookup,product:ProductFacts,question:string) {
  try {return await lookup(question);}
  catch {return answerKnowledge(emptyKnowledge(),product,question,true);}
}

export function withheld(language:Language,question:string,knowledge:KnowledgeResult) {
  if (!blockedKnowledgeQuestion(question,knowledge.blocked)) return;
  const price=blockedKnowledgeQuestion(question,["pricing"]);
  if (language==="Telugu") {
    if (!price) return "ఆ విషయం మా టీమ్‌తో చెక్ చేయాలండి.";
    // Acknowledge a stated deadline without treating it as a callback time.
    const text=normalizeSpeech(question);
    const date=text.match(/(?:^| )((?:ఈ రోజు|ఈరోజు|ఇవాళ|రేపు)(?: (?:పొద్దున|ఉదయం|సాయంత్రం|మధ్యాహ్నం))?) (?:నాకు )?(?:ఉన్నది ఇంటర్వ్యూ|ఇంటర్వ్యూ (?:ఉంది|ఉందండి|ఉన్నది|ఉంటుంది))(?= |$)/u);
    if (date && /(?:నాకు|నా) /u.test(text) && !/లేదు|కాదు|క్యాన్సిల్|వాయిదా/u.test(text)) {
      return date[1]+" ఇంటర్వ్యూ అన్నారు కదా. ప్రైస్ ఇంకా కన్ఫర్మ్ కాలేదండి.";
    }
    return "ఆ ధర ఇంకా కన్ఫర్మ్ కాలేదండి.";
  }
  if (language==="Hindi") return price ? "इस कीमत की पुष्टि अभी नहीं हुई है।" : "टीम से इसकी पुष्टि करनी होगी।";
  return price ? "That price hasn’t been confirmed yet." : "Our team needs to confirm that first.";
}

// Incomplete endings merit a brief hold even after a provider's final event.
// An explicit request to wait never supplies a prefix to the next answer.
export function turnPause(value:string) {
  const text=normalizeSpeech(value);
  if (/^(?:ఒక్క |ఒక |ఓ )?(?:నిమిషం|సెకండ్|సెకను|ఆగండి|ఆగు|వెయిట్)(?: అండి| ఆగండి| చేయండి)?$|^(?:just a moment|one (?:minute|second)|give me a (?:second|minute)|hold on|wait|एक मिनट)(?: please)?$/u.test(text)) return {delay:6500,join:false};
  if (/(?:^| )(?:నేను అడిగేది|నేను అడుగుతున్నది|నాకు కావాల్సింది|నా డౌట్ ఏంటంటే|అంటే|ఏంటంటే|నాకు ఒక|అసలు నేను|దాని గురించి నేను|what i meant was|actually i was|my question is|i was wondering if|i wanted to ask about|but what about|मेरा सवाल है)$/u.test(text))
    return {delay:1100,join:true};
}

export type VoicePath="action"|"control"|"search"|"approved"|"unverified"|"model";
export function traceVoice(event:"interruption"|"recognized"|"first_audio"|"played"|"failed"|"knowledge_unavailable"|"wait"|"lookup"|"decision",duration:number,language:Language,path?:VoicePath,revision?:number) {
  if (process.env.CALLWINS_VOICE_METRICS!=="true") return;
  // Never log utterances, URLs, contact ids or provider payloads.
  console.info(JSON.stringify({component:"callwins.voice",event,language,path,revision,ms:Math.max(0,Math.round(duration))}));
}
