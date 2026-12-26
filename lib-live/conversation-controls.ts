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
  agent_identity:"explicitly asks who the speaker is, whether human, a bot or AI",
  call_reason:"explicitly asks where this call is from or why they were called",
  call_language:"caller asks to use the active language, not product language support",
  line_check:"whether the speaker can hear the caller",
  listen:"asks whether they can speak to the assistant or wants the floor",
  repeat_reply:"explicitly asks to hear the last agent utterance again",
  correction:"caller says the assistant misunderstood; no new factual question",
  small_talk:"a social greeting or asking how the assistant is doing",
  clarify:"garbled audio, incomplete or ambiguous speech; no intelligible question",
} as const;
export type ConversationTopic=keyof typeof conversationTopics;

const aboutName=/(?:నీ|మీ|నువ్వు|మీరు|నీకేం|మీరేం) *(?:పేర|నేమ్)|(?:^| )(?:పేరేంటి|పేరేమిటి|పేరు ఏంటి|పేరు ఏమిటి|పేరు చెప్ప|నేమ్ ఏంటి|నేమేంటి)|మిమ్మల్ని (?:ఎలా|ఏమని) పిల|నిన్ను (?:ఎలా|ఏమని) పిల|(?:nee|ni|mee|mi) *(?:peru|perenti|peremiti|name)\b|\byour (?:first )?name\b|\bwhat (?:should|can|do) i call you\b|\bwho am i (?:speaking|talking) (?:with|to)\b|(?:आपका|तुम्हारा) नाम|नाम क्या है/u;
const aboutOther=/(?:నా|తన|వాళ్ళ|వాళ్ల|కంపెనీ|యాప్|టూల్|ప్రొడక్ట్|వెబ్సైట్|సైట్|ప్లాన్|బిజినెస్|బ్రాండ్|టీమ్|కోర్సు) *(?:కి |ది |యొక్క )?(?:పేర|నేమ్)|(?:my|his|her|product|app|business|team|company|website|brand|your company s) name|मेरा नाम|कंपनी का नाम/u;
const reason=/(?:కాల్|ఫోన్|మీరు|నువ్వు) ఎక్కడి (?:నుంచి|నుండి)|ఎక్కడి (?:నుంచి|నుండి).{0,16}(?:కాల్|ఫోన్)|ఎందుకు (?:నాకు |మీరు )?(?:కాల్|ఫోన్)|(?:కాల్|ఫోన్) ఎందుకు|ఏం పనిమీద|enduku (?:call|phone)|why (?:did you call|are you calling)|क्यों कॉल/u;
const who=/(?:నువ్వు|మీరు) ?ఎవర[ుూ]|ఎవరండ[ిీ]|ఎవరో చెప్ప|ఎవరు (?:మీరు|నువ్వు|మాట్లాడుతు|కాల్ చేశ)|^ఎవరు$|meeru evaru|\bwho (?:is this|are you|s speaking)(?: please| calling)?$|कौन बोल/u;
const bot=/\b(?:are you|is this) (?:real\b|(?:an? )?(?:human|bot|ai|robot)\b)|(?:మీరు|నువ్వు|మీరేమైనా) (?:రోబో|మనిష|ఏఐ|బాట్)|(?:రోబో|మనిషి?|ఏఐ|బాట్) ?నా|మనిషా|(?:आप|तुम) (?:कोई )?(?:इंसान|रोबोट|बॉट)/u;
const notAsking=/అడగలే|అడగట్లే|చెప్పొద్దు|చెప్పకండి|వద్దు|\b(?:don t (?:repeat|tell|say|want)|didn t ask|not asking|stop repeating)\b|मत बताइए/u;
// "Can I speak to you?" asks for the floor, not the name of the speaker.
const wantsFloor=/^(?:(?:ఏంటి|ఒక్కసారి|నేను|అండి|కాదు|మరి) )*(?:(?:నీతో|మీతో) (?:నేను )?మాట్లాడ(?:తా\S*|గలనా|ొచ్చా|వచ్చా|చ్చా|ాలా|ాలి)|మాట్లాడ(?:ొచ్చా|వచ్చా|నా)|నా మాట వినండి|ముందు నేను చెప్తా|can i (?:speak|talk)(?: (?:to|with) you)?|let me (?:speak|finish)|क्या मैं आपसे बात कर सकत[ाी] हूँ)(?: అండి| please)?$/u;

// The call record proves which number was dialled. It does not prove where
// the business obtained it. Never infer a signup, referral or consent history.
export function asksNumberSource(input:string) {
  const text=normalizeSpeech(input);
  if (/(?:^| )(?:నా|మా|ఈ) (?:ఫోన్ |మొబైల్ )?నె?ంబ(?:ర్|రు)(?: |$)/u.test(text)) {
    return /(?:ఎలా|ఎక్కడ|ఎవరు|ఎవరి నుంచి).{0,45}(?:వచ్చ|దొరిక|పొంద|తీసు|ఇచ్చ|తెలిస|సేకరి)|ఎవరిచ్చ|వచ్చింది ఎలా/u.test(text) &&
      !/మెసేజ్|వాట్సాప్|ఓటీపీ|\b(?:otp|whatsapp|message)\b/u.test(text);
  }
  return /\b(?:(?:how|where) (?:did |do |have )?(?:you|your team|your company) (?:get|got|find|obtain|have)|who (?:gave|sent) you) my (?:phone |mobile )?number\b|मेरा (?:फोन )?नंबर.{0,15}(?:कैसे मिला|कहाँ से|किसने दिया)/u.test(text);
}
export function numberSourceReply(language:Language) {
  if (language==="Telugu") return "మీ నంబర్ మాకు ఎక్కడి నుంచి వచ్చిందో నా దగ్గర వివరాలు లేవండి.";
  if (language==="English") return "I can’t see how we got your number.";
  if (language==="Hindi") return "मुझे नहीं दिख रहा कि आपका नंबर हमें कहाँ से मिला।";
}
const social=/^(?:(?:హలో|హాయ్|hello|hi) )?(?:(?:మీరు |నువ్వు )?(?:ఎలా ఉన్నారు|ఎలాగున్నారు|ఎలా ఉన్నావ్|ఎలా ఉన్నావు|బాగున్నారా|బాగున్నావా)|how are you|how s it going|कैसे हैं)(?: అండి| మీరు| today)?$/u;

export function conversationIntent(input:string):ConversationTopic|undefined {
  const text=normalizeSpeech(input);
  if (wantsFloor.test(text)) return "listen";
  if (!notAsking.test(text)) {
    if (reason.test(text)) return "call_reason";
    if ((aboutName.test(text) || /^(?:మీరు|మిమ్మల్ని|నిన్ను) (?:ఎవరని|ఏమని|ఎలా) పిలవాలి/u.test(text)) && !aboutOther.test(text)) return "agent_name";
    if (bot.test(text) || who.test(text)) return "agent_identity";
  }
  if (social.test(text) || /^(?:హలో )?(?:మీరు |నువ్వు )?(?:బానే|బాగానే|బాగా) ఉన్నా(?:రు|వు) కదా(?: అండి)?(?: హలో)?$/u.test(text)) return "small_talk";
}

// A topic prediction is not evidence that the caller asked for an introduction.
// Use the current utterance only. Prior answers often include the assistant's
// own name and would otherwise satisfy this check on every turn.
export function groundedConversationTopic(topic:ConversationTopic,input:string):ConversationTopic {
  if (!["agent_name","agent_identity","call_reason","repeat_reply","small_talk","listen"].includes(topic)) return topic;
  const text=normalizeSpeech(input);
  const direct=conversationIntent(text);
  if (direct) return direct;
  if (!text || notAsking.test(text)) return "clarify";
  if (topic==="agent_name" && !aboutOther.test(text) &&
      /(?:ఏమని|ఎలా|ఏ పేరుతో) పిల|(?:మీ|నీ) శుభనామం|\b(?:address you|go by|what (?:may|could) i call you|your full name)\b|आपको .{0,24}(?:नाम|बुला)|(?:आप|तुम) का नाम/u.test(text)) return topic;
  if (topic==="agent_identity" &&
      /అవతల (?:వ్యక్తి|మనిషి)|(?:ఏఐ|రోబో) (?:కదా|మీరు)|\b(?:am i (?:speaking|talking) to (?:a |an )?(?:person|robot|human|ai)|who s on the line)|(?:आप|तुम) कौन/u.test(text)) return topic;
  if (topic==="call_reason" &&
      /కాల్.{0,16}(?:దేనికి|సంగతి|గురించి)|\b(?:purpose of (?:this|your) call|what s this call about|where are you calling from)\b|कॉल क्यों/u.test(text)) return topic;
  if (topic==="repeat_reply" &&
      /(?:మళ్లీ|మళ్ళీ|ఇంకోసారి|మరోసారి).{0,18}(?:చెప్ప|చెప్త)|వినిపించలే|\b(?:repeat|say (?:that|it) (?:again|once more)|didn t catch)\b|फिर से (?:बोल|बता)|दोहरा/u.test(text)) return topic;
  return "clarify";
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
      if (language==="Telugu") return last.includes("నా పేరు "+name) ? name+" అండి." : "నా పేరు "+name+" అండి.";
      if (language==="Hindi") return last.includes("मेरा नाम "+name) ? name+"।" : "मेरा नाम "+name+" है।";
      if (language==="English") return last.includes("My name’s "+name) ? name+"." : "My name’s "+name+".";
      return identity;
    case "agent_identity":
      if (last===identity) {
        if (language==="Telugu") return "నేను ఏఐ అసిస్టెంట్‌ని అండి.";
        if (language==="Hindi") return "मैं एक एआई असिस्टेंट हूँ।";
        if (language==="English") return "I’m an AI assistant.";
      }
      return identity;
    case "call_reason": {
      const intro=introduction(language,product);
      // Once disclosure has played, answer "why" without another introduction.
      return intro && identity && last ? intro.slice(identity.length).trim() : intro;
    }
    case "repeat_reply": return last || repeatLine(language);
    case "call_language": return languagePreferenceLine(language);
    case "clarify":
      if (language==="Telugu") return last?.includes("ఇంకోసారి చెప్తారా") ? "ఏ విషయం గురించో కొంచెం వివరంగా చెప్తారా అండి?" : "సారీ అండి, సరిగ్గా అర్థం కాలేదు. ఇంకోసారి చెప్తారా?";
      return repeatLine(language);
    case "listen":
      if (language==="Telugu") return "ఆ, చెప్పండి. వింటున్నా.";
      if (language==="Hindi") return "हाँ जी, बताइए।";
      if (language==="English") return "Of course, I’m listening.";
      break;
    case "line_check":
      if (language==="Telugu") return "ఆ, మీ మాట వినిపిస్తోందండి. మీకు వినిపిస్తోందా?";
      if (language==="Hindi") return "जी, आपकी आवाज़ आ रही है। आपको मेरी आवाज़ आ रही है?";
      if (language==="English") return "I can hear you. Can you hear me?";
      break;
    case "small_talk":
      if (language==="Telugu") return last?.includes("మీరు ఎలా ఉన్నారు") ? "బాగున్నానండి, థాంక్స్." : "బాగున్నానండి, మీరు ఎలా ఉన్నారు?";
      if (language==="Hindi") return "मैं ठीक हूँ, आप कैसे हैं?";
      if (language==="English") return "I’m doing well, thanks. How are you?";
      break;
    case "correction":
      if (language==="Telugu") return "సారీ అండి, మీ మాట సరిగ్గా పట్టుకోలేదు. చెప్పండి, వింటున్నా.";
      if (language==="Hindi") return "माफ़ कीजिए, ठीक से समझ नहीं आया। आप बताइए।";
      if (language==="English") return "Sorry, I misunderstood. Go ahead, I’m listening.";
  }
}
