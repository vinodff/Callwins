import type { ProductFacts } from "../lib/product-facts";
import type { Language } from "../lib/types";
import { languagePreferenceLine, languageSwitchLine, readCallLanguageRequest, repeatLine } from "./conversation-style";

/** Keep the original transcript intact. Only the remainder is an actionable question. */
export function languageTurn(current:Language,input:string,enabled?:readonly Language[]) {
  const request=readCallLanguageRequest(input);
  if (!request) return {language:current,question:input};
  if (request.language!==current && enabled && !enabled.includes(request.language)) {
    const unavailable:Partial<Record<Language,string>>={
      Telugu:"సారీ అండి, ఈ కాల్‌లో ఆ భాష అందుబాటులో లేదు. తెలుగులో మాట్లాడొచ్చా?",
      Hindi:"माफ़ कीजिए, इस कॉल पर वो भाषा उपलब्ध नहीं है। हिंदी में बात करें?",
      English:"Sorry, that language isn’t available on this call. Can we continue in English?",
    };
    return {language:current,question:request.continuation,ack:unavailable[current] ?? repeatLine(current)};
  }
  const changed=request.language!==current;
  return {
    language:request.language,question:request.continuation,
    ack:request.continuation ? undefined : changed ? languageSwitchLine(request.language) : languagePreferenceLine(current),
  };
}

export const normalizeSpeech=(value:string)=>value.normalize("NFC").toLowerCase()
  .replace(/[\u200c\u200d]/gu,"").replace(/[^\p{L}\p{M}\p{N}]+/gu," ").trim();

// These conversational intents can be selected by the model too. The model
// never supplies a name, a spoken sentence or an action for these intents.
export const conversationTopics={
  agent_name:"the assistant's name, how to address it, or correcting a guessed name",
  agent_identity:"whether the speaker is human, a bot or AI",
  call_reason:"who is calling, where from, why this call",
  call_language:"caller asks to use the active language, not product language support",
  line_check:"whether the speaker can hear the caller",
  repeat_reply:"explicitly asks to hear the last agent utterance again",
  correction:"caller says the assistant misunderstood; no new factual question",
  small_talk:"a social greeting or asking how the assistant is doing",
  clarify:"garbled audio, incomplete or ambiguous speech; no intelligible question",
} as const;
export type ConversationTopic=keyof typeof conversationTopics;

const aboutName=/(?:నీ|మీ|నువ్వు|మీరు|నీకేం|మీరేం) *(?:పేర|నేమ్)|(?:^| )(?:పేరేంటి|పేరేమిటి|పేరు ఏంటి|పేరు ఏమిటి|పేరు చెప్ప|నేమ్ ఏంటి|నేమేంటి)|మిమ్మల్ని (?:ఎలా|ఏమని) పిల|నిన్ను (?:ఎలా|ఏమని) పిల|(?:nee|ni|mee|mi) *(?:peru|perenti|peremiti|name)\b|\byour (?:first )?name\b|\bwhat (?:should|can|do) i call you\b|\bwho am i (?:speaking|talking) (?:with|to)\b|(?:आपका|तुम्हारा) नाम|नाम क्या है/u;
const aboutOther=/(?:నా|తన|వాళ్ళ|వాళ్ల|కంపెనీ|యాప్|టూల్|ప్రొడక్ట్|వెబ్సైట్|సైట్|ప్లాన్|బిజినెస్|బ్రాండ్|టీమ్|కోర్సు) *(?:కి |ది |యొక్క )?(?:పేర|నేమ్)|(?:my|his|her|product|app|business|team|company|website|brand|your company s) name|मेरा नाम|कंपनी का नाम/u;
const reason=/ఎక్కడి (?:నుంచి|నుండి)|ఎందుకు (?:నాకు |మీరు )?(?:కాల్|ఫోన్)|(?:కాల్|ఫోన్) ఎందుకు|ఎందుకు చేశారు|ఏం పనిమీద|enduku (?:call|phone)|why (?:did you call|are you calling)|क्यों कॉल/u;
const who=/ఎవర[ుూ]|ఎవరండ[ిీ]|ఎవరో చెప్ప|meeru evaru|who (?:is this|are you)|कौन बोल/u;
const bot=/\b(?:human|are you (?:real|a bot|an? ai))\b|రోబో|మనిషి|ఏఐ ?నా|బాట్|ఇది ఏఐ|इंसान|रोबोट/u;
const social=/^(?:(?:హలో|హాయ్|hello|hi) )?(?:ఎలా ఉన్నారు|ఎలాగున్నారు|ఎలా ఉన్నావ్|ఎలా ఉన్నావు|బాగున్నారా|బాగున్నావా|how are you|how s it going|कैसे हैं)(?: అండి| మీరు| today)?$/u;

export function conversationIntent(input:string):ConversationTopic|undefined {
  const text=normalizeSpeech(input);
  if (reason.test(text)) return "call_reason";
  if (aboutName.test(text) && !aboutOther.test(text)) return "agent_name";
  if (bot.test(text)) return "agent_identity";
  if (who.test(text)) return "call_reason";
  if (social.test(text)) return "small_talk";
}

export function teluguIdentity(product:ProductFacts) {
  const name=product.spokenName?.trim();
  return name ? "నేను "+name+", "+product.name+" ఏఐ అసిస్టెంట్‌ని." : "నేను "+product.name+" ఏఐ అసిస్టెంట్‌ని.";
}

export function identityLine(language:Language,product:ProductFacts) {
  const name=product.spokenName?.trim();
  if (language==="Telugu") return teluguIdentity(product);
  if (language==="English") return "I’m "+(name ? name+", " : "")+"the AI assistant for "+product.name+".";
  if (language==="Hindi") return "मैं "+(name ? name+", " : "")+product.name+" का एआई असिस्टेंट हूँ।";
}

export function introduction(language:Language,product:ProductFacts) {
  const identity=identityLine(language,product);
  if (!identity) return;
  const reason=language===product.language ? product.callReason?.trim() : undefined;
  const sentence=reason && (/[.?!।]$/u.test(reason) ? reason : reason+".");
  const fallback=language==="Telugu" ? "ఈ టూల్‌తో మీరేం చేయొచ్చో చెప్పాలని కాల్ చేశా."
    : language==="Hindi" ? "इस टूल के बारे में बताने के लिए कॉल किया है।" : "I’m calling to explain how the tool works.";
  return identity+" "+(sentence || fallback);
}

export function conversationReply(intent:ConversationTopic,language:Language,product:ProductFacts,last?:string) {
  const name=product.spokenName?.trim();
  const identity=identityLine(language,product);
  switch (intent) {
    case "agent_name":
      if (!name || !last) return identity;
      if (language==="Telugu") return last.includes("నా పేరు "+name) ? name+" అండి. "+product.name+" ఏఐ అసిస్టెంట్‌ని." : "నా పేరు "+name+" అండి.";
      if (language==="Hindi") return "मेरा नाम "+name+" है।";
      if (language==="English") return "My name’s "+name+".";
      return identity;
    case "agent_identity": return identity;
    case "call_reason": return introduction(language,product);
    case "repeat_reply": return last || identity;
    case "call_language": return languagePreferenceLine(language);
    case "clarify":
      if (language==="Telugu") return last?.includes("ఇంకోసారి చెప్తారా") ? "మీ మాట కాస్త కట్ అవుతోంది. ఒక్కసారి నెమ్మదిగా చెప్తారా?" : "సారీ అండి, సరిగ్గా అర్థం కాలేదు. ఇంకోసారి చెప్తారా?";
      return repeatLine(language);
    case "line_check":
      if (language==="Telugu") return "ఆ, మీ మాట వినిపిస్తోందండి. మీకు వినిపిస్తోందా?";
      if (language==="Hindi") return "जी, आपकी आवाज़ आ रही है। आपको मेरी आवाज़ आ रही है?";
      if (language==="English") return "I can hear you. Can you hear me?";
      break;
    case "small_talk":
      if (language==="Telugu") return "బాగున్నానండి, మీరు ఎలా ఉన్నారు?";
      if (language==="Hindi") return "मैं ठीक हूँ, आप कैसे हैं?";
      if (language==="English") return "I’m doing well, thanks. How are you?";
      break;
    case "correction":
      if (language==="Telugu") return "సారీ అండి, మీ మాట సరిగ్గా పట్టుకోలేదు. చెప్పండి, వింటున్నా.";
      if (language==="Hindi") return "माफ़ कीजिए, ठीक से समझ नहीं आया। आप बताइए।";
      if (language==="English") return "Sorry, I misunderstood. Go ahead, I’m listening.";
  }
}
