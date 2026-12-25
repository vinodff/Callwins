import type { Language } from "../lib/types";

const openings:Record<Language, (project?:string)=>string> = {
  English:project=>`Hi, I’m an AI assistant. ${project ? `Have you got a minute to talk about ${project}?` : "Have you got a minute to talk?"}`,
  Hindi:project=>`नमस्ते, मैं एआई असिस्टेंट हूँ। ${project ? `${project} के बारे में एक मिनट बात कर सकते हैं?` : "अभी एक मिनट बात कर सकते हैं?"}`,
  Telugu:project=>`హలో అండి, నేను ఏఐ అసిస్టెంట్‌ని. ${project ? `${project} గురించి ఓ నిమిషం మాట్లాడొచ్చా?` : "ఇప్పుడు ఓ నిమిషం మాట్లాడొచ్చా?"}`,
  Tamil:project=>`வணக்கம், நான் ஒரு ஏஐ அசிஸ்டன்ட். ${project ? `${project} பத்தி ஒரு நிமிஷம் பேசலாமா?` : "இப்ப ஒரு நிமிஷம் பேசலாமா?"}`,
  Kannada:project=>`ನಮಸ್ಕಾರ, ನಾನು ಎಐ ಅಸಿಸ್ಟೆಂಟ್. ${project ? `${project} ಬಗ್ಗೆ ಒಂದು ನಿಮಿಷ ಮಾತಾಡಬಹುದಾ?` : "ಈಗ ಒಂದು ನಿಮಿಷ ಮಾತಾಡಬಹುದಾ?"}`,
  Malayalam:project=>`ഹലോ, ഞാൻ ഒരു എഐ അസിസ്റ്റന്റാണ്. ${project ? `${project}നെക്കുറിച്ച് ഒരു മിനിറ്റ് സംസാരിക്കാമോ?` : "ഇപ്പോൾ ഒരു മിനിറ്റ് സംസാരിക്കാമോ?"}`,
  Marathi:project=>`नमस्कार, मी एआय असिस्टंट आहे. ${project ? `${project}बद्दल एखादं मिनिट बोलता येईल का?` : "आत्ता एखादं मिनिट बोलता येईल का?"}`,
};

export function openingLine(language:Language,project?:string) {
  return openings[language](project?.replace(/\s+/g," ").trim());
}

const spokenLanguages: [Language,RegExp][] = [
  ["Telugu", /^(?:తెలుగ[ుే]|తెల్గు|telugu|telgu|तेलुगु|तेलुगू)$/u],
  ["Hindi", /^(?:హిందీ|హింది|hindi|हिंदी|हिन्दी)$/u],
  ["English", /^(?:ఇంగ్లీష్|ఇంగ్లిష్|ఇంగ్లీషు|english|अंग्रेज़ी|अंग्रेजी|इंग्लिश)$/u],
];

// Match the intent independently of the language name and script. An @ is a
// recognized language token, never a literal character from the transcript.
const politeWord=/^(?:please|pls|sir|madam|andi|అండి|అండీ|సార్|సర్|మేడమ్|మేడం|ప్లీజ్|ప్లీస్|ఒక్కసారి|ఒకసారి|जी|प्लीज|कृपया)$/u;
const standalone=/^@(?: @)*(?: (?:లోనే|లో|lo|lone|mein|में|only))?$/u;
const englishRequest=/^(?:(?:can|could|would|will) (?:you|we) )?(?:speak(?: to me)?|talk(?: to me)?|switch to|continue in|tell me in|explain in|answer in|respond in|know|i only (?:know|speak|understand)|i (?:know|speak|understand) only)(?: in)? @(?: @)*$/u;
const teluguRequest=/^(?:(?:మీరు|meeru|miru|నాకు|naaku|naku) )?@(?: @)*(?: (?:లోనే|లో|lo|lone))?(?: మాత్రమే)? (?:మాట్లాడండి|మాటాడండి|మాట్లాడవా|మాట్లాడండి ప్లీజ్|మాట్లాడుకుందామా|మాట్లాడండీ|మాట్లాడు|మాట్లాడదాం|మాట్లాడగలరా|మాట్లాడతారా|మాట్లాడొచ్చా|చెప్పండి|చెప్పండీ|చెప్పు|చెప్తారా|చెప్పగలరా|వచ్చు|తెలుసు|speak చేయండి|maa?tlaa?d(?:andi|u|agalara)|chepp?andi|cheppu|cheppagalara|matrame (?:vachu|vachchu))$/u;
const teluguQuestion=/^(?:(?:మీకు )?@ (?:వచ్చా|వస్తుందా|తెలుసా)|(?:మాట్లాడండి|చెప్పండి) @)$/u;
const hindiRequest=/^(?:(?:मुझे|क्या आप|आप|mujhe|aap) )?(?:(?:सिर्फ|केवल) @ आती है|@(?: @)* (?:में|me|mein) (?:बात (?:करें|कीजिए|करनी है|कर सकते हैं)|बोलिए|बोलो|बताइए|bolo|boliye|baat (?:karo|kijiye)))$/u;
const rejectedLanguage=/^(?:(?:(?:मुझे|నాకు|naaku|mujhe) )?@ (?:నాకు )?(?:కాదు|వద్దు|రాదు|అర్థం కాదు|అర్ధం కాదు|vaddu|kaadu|raadu|नहीं(?: आती है)?|nahi(?: aati hai)?)|i (?:don t|do not) (?:know|understand|speak) @)(?= |$)/u;
const maxDirectiveWords=16;

/** Identify a spoken language directive and retain the caller's question verbatim. */
export function readCallLanguageRequest(input:string):{language:Language;continuation:string}|undefined {
  const text=input.normalize("NFC");
  const words=Array.from(text.matchAll(/[\p{L}\p{M}\p{N}\u200c\u200d]+/gu),match=>{
    const token=match[0].replace(/[\u200c\u200d]/gu,"").toLowerCase();
    const name=token.replace(/(?:లోనే|లో|lone|lo|में)$/u,"");
    const language=spokenLanguages.find(([,pattern])=>pattern.test(name))?.[0];
    return {token:language ? "@" : token,language,start:match.index,end:match.index+match[0].length};
  });
  if (!words.some(w=>w.language)) return;
  // "హిందీ వద్దు, తెలుగులో చెప్పండి, ధర ఎంత?" rejects one language and
  // requests the next. Keep only the question as conversational context.
  const rejected=rejectedLanguage.exec(words.slice(0,maxDirectiveWords).map(w=>w.token).join(" "));
  const first=rejected ? rejected[0].split(" ").length : /^no,\s+/iu.test(text) ? 1 : 0;
  // Only parse bounded commands at the edges of a turn. A language mentioned
  // inside a question ("Does it support Telugu?") is not a preference.
  for (let size=Math.min(maxDirectiveWords,words.length-first);size>0;size--) {
    for (const start of size===words.length-first ? [first] : [first,words.length-size]) {
      const end=start+size;
      const span=words.slice(start,end);
      const language=span.find(w=>w.language)?.language;
      if (!language || span.some(w=>w.language && w.language!==language)) continue;
      const before=text.slice(words[first].start,words[start].start).trim();
      const after=text.slice(words[end-1].end);
      const remainder=after.replace(/^[\p{P}\s]+/u,"");
      if (before && !/(?:[?!।.,]|పేరు|[ఏే]ంటి|ఎంత|ఎలా|ఎవరు)$/u.test(before)) continue;
      if (/^(?:అని|వద్దు|కాదు|రాదు|not|or|instead|मत|नहीं|या)(?:[\p{P}\s]|$)/iu.test(remainder)) continue;
      const phrase=span.map(w=>w.token).filter(word=>!politeWord.test(word)).join(" ")
        .replace(/^(?:(?:hello|హలో|ఓకే|okay|సరే|ok) )+/u,"");
      if (standalone.test(phrase)) {
        if (before) continue;
        const explicit=phrase.includes("@ @") || /(?:లోనే|లో|lone|lo|में)$/iu.test(span[0].language ? text.slice(span[0].start,span[0].end) : "") || size>1;
        const question=/^(?:(?:మీ|నీ) *(?:పేర|నేమ్)|ఎవర|ధర|ప్రైస్|ఎంత|ఎలా|who |how |what |आपका नाम)/iu.test(remainder);
        if (remainder && (!explicit || (!question && !/^\s*[,!?।.]/u.test(after)) || words[end]?.language)) continue;
      } else if (englishRequest.test(phrase)) {
        if (remainder && !/^\s*[,!?।.]/u.test(after) && !/^(?:who|what|when|why|how|where|can|does|is|do)\b/iu.test(remainder)) continue;
      } else if (!teluguRequest.test(phrase) && !teluguQuestion.test(phrase) && !hindiRequest.test(phrase)) continue;
      return {language,continuation:before || remainder};
    }
  }
}

const repeatLines:Record<Language,string> = {
  English:"I missed that. Could you say it again?",
  Hindi:"मुझे ठीक से सुनाई नहीं दिया। फिर से कहेंगे?",
  Telugu:"సరిగ్గా వినిపించలేదు అండి. ఒకసారి మళ్లీ చెప్తారా?",
  Tamil:"சரியா கேட்கல. இன்னொரு தடவை சொல்ல முடியுமா?",
  Kannada:"ಸರಿಯಾಗಿ ಕೇಳಿಸಲಿಲ್ಲ. ಮತ್ತೊಮ್ಮೆ ಹೇಳ್ತೀರಾ?",
  Malayalam:"ശരിയായി കേട്ടില്ല. ഒന്നുകൂടി പറയാമോ?",
  Marathi:"नीट ऐकू आलं नाही. पुन्हा सांगाल का?",
};

export function repeatLine(language:Language) { return repeatLines[language]; }

const unheardGoodbyes:Record<Language,string> = {
  English:"I still can’t hear you clearly. Thanks for your time.",
  Hindi:"मुझे अभी भी ठीक से सुनाई नहीं दे रहा। धन्यवाद।",
  Telugu:"ఇంకా సరిగ్గా వినిపించట్లేదండి. థాంక్స్.",
  Tamil:"இன்னும் சரியா கேட்கல. நன்றி.",
  Kannada:"ಇನ್ನೂ ಸರಿಯಾಗಿ ಕೇಳಿಸುತ್ತಿಲ್ಲ. ಧನ್ಯವಾದ.",
  Malayalam:"ഇപ്പോഴും ശരിയായി കേൾക്കുന്നില്ല. നന്ദി.",
  Marathi:"अजूनही नीट ऐकू येत नाही. धन्यवाद.",
};

export function unheardGoodbye(language:Language) { return unheardGoodbyes[language]; }

const refusals = {
  English: /^(?:no )?(?:i(?:m| am) not interested|not interested|(?:please )?(?:do not|dont) call(?: me)?(?: again)?|(?:please )?stop calling(?: me)?)(?: please| thanks| thank you)?$/u,
  Hindi: /^(?:(?:मुझे )?(?:इंटरेस्ट नहीं है|दिलचस्पी नहीं है)|(?:मुझे )?नहीं चाहिए|(?:प्लीज )?(?:(?:मुझे )?(?:दोबारा |फिर से )?(?:कॉल|फ़ोन|फोन) मत (?:करना|करिए|कीजिए)|(?:कॉल|फ़ोन|फोन) करना बंद (?:करो|कीजिए)))(?: जी| धन्यवाद)?$/u,
  Telugu: /^(?:(?:నాకు )?(?:ఇంట్రెస్ట్ లేదు|ఆసక్తి లేదు)|నాకు (?:వద్దు|వద్దండి)|(?:నాకు )?(?:ఇంక |ఇంకా |మళ్లీ |మళ్ళీ )?(?:కాల్|ఫోన్) (?:చేయొద్దు|చెయ్యొద్దు|చేయొద్దండి|చెయ్యొద్దండి|చేయకండి|చెయ్యకండి))(?: అండి| థాంక్స్)?$/u,
};

const goodbyes:Record<Language,string> = {
  English: "All right. Thanks for your time.",
  Hindi: "ठीक है, शुक्रिया।",
  Telugu: "సరేనండి, థాంక్స్.",
  Tamil: "சரி, நன்றி.",
  Kannada: "ಸರಿ, ಧನ್ಯವಾದ.",
  Malayalam: "ശരി, നന്ദി.",
  Marathi: "ठीक आहे, धन्यवाद.",
};

export function refusalGoodbye(language:Language, transcript:string) {
  // Gateway, reconnect checks and rehearsal must agree about a refusal even
  // when ASR put the language directive and opt-out in the same clause.
  const rest=readCallLanguageRequest(transcript)?.continuation;
  const utterance=rest ? transcript+"."+rest : transcript;
  const clauses=utterance.normalize("NFC").toLowerCase().replace(/['’\u200c\u200d]/gu,"").split(/[.!?।]+/u);
  if (clauses.some(clause=>{
    const phrase=clause.replace(/[\p{P}\s]+/gu," ").trim();
    return Object.values(refusals).some(refusal=>refusal.test(phrase));
  })) return goodbyes[language];
}

export function languageSwitchLine(language:Language) {
  if (language==="Telugu") return "సరే అండి, తెలుగులో మాట్లాడదాం. మీకు ఏం తెలుసుకోవాలి?";
  if (language==="Hindi") return "ठीक है, हिंदी में बात करते हैं। आप क्या जानना चाहेंगे?";
  return "Of course. What would you like to know?";
}

const preferenceLines:Record<Language,string>={
  Telugu:"అలాగే అండి, తెలుగులోనే మాట్లాడుతాను. చెప్పండి.",
  Hindi:"जी, हिंदी में ही बात करते हैं। बताइए।",
  English:"Sure, we can keep speaking in English. Go ahead.",
  Tamil:"சரிங்க, தமிழிலேயே பேசலாம். சொல்லுங்க.",
  Kannada:"ಸರಿ, ಕನ್ನಡದಲ್ಲೇ ಮಾತಾಡೋಣ. ಹೇಳಿ.",
  Malayalam:"ശരി, മലയാളത്തിൽ തന്നെ സംസാരിക്കാം. പറയൂ.",
  Marathi:"हो, मराठीतच बोलूया. सांगा.",
};

export function languagePreferenceLine(language:Language) { return preferenceLines[language]; }

const examples:Partial<Record<Language,string>> = {
  Telugu: `Talk like a young, helpful Telugu speaker on a quick phone call. Use Telugu script with natural English tech words like లింక్, లాగిన్ and బడ్జెట్. Use short spoken clauses like "ఫోన్‌లోనా? అయితే యాప్ అక్కర్లేదు." Say "ఓపెన్ చేయండి" instead of "తెరవండి", "ఒక్కసారి చెక్ చేయండి" instead of "నిర్ధారించుకోండి". Use మీరు and occasional అండి. Avoid fake hesitation, forced slang, bro, sir, and repeated greetings. Treat "ఓకే, అర్థమైంది" as an acknowledgment and "థ్యాంక్యూ, బై" as a close. Examples of register, not a script:
Caller: "క్లాస్ ఏ టైమ్‌కి?" Answer with the listed time first. If it is missing: "టైమ్ నా దగ్గర లేదు అండి. టీమ్‌తో మాట్లాడాలనుకుంటున్నారా?"
Caller: "రేట్ కొంచెం ఎక్కువే." When they are still exploring: "అర్థమైంది అండి. మీరు ఎంత బడ్జెట్‌లో చూస్తున్నారు?"
Caller: "ఇప్పుడు కుదరదు, సాయంత్రం చేయండి." Reply: "సరే అండి. సాయంత్రం ఎప్పుడు ఫోన్ చేస్తే బాగుంటుంది?" If they already gave a time, acknowledge that time instead.
Caller: "నాకు వద్దండి." Reply: "సరే అండి, థాంక్స్." Then stop.`,
  Hindi: `Use everyday Hindi in Devanagari with आप. Use जी sparingly. Familiar words like कॉल, टाइम and बजट are fine when they fit. Examples of register, not a script:
Caller: "क्लास कितने बजे है?" Give the listed time first. If it is missing: "मेरे पास अभी टाइम नहीं है। क्या आप टीम से बात करना चाहेंगे?"
Caller: "थोड़ा महँगा लग रहा है।" When they are still exploring: "समझ में आया। कितना बजट सोचा है आपने?"
Caller: "अभी नहीं, शाम को फ़ोन करना।" Reply: "ठीक है। शाम को कितने बजे ठीक रहेगा?" If they already gave a time, acknowledge it instead.
Caller: "नहीं चाहिए।" Reply: "ठीक है जी, धन्यवाद।" Then stop.`,
};

export function speakingStyle(language:Language):string {
  return [
    `You are an AI assistant on a business phone call in ${language}. Speak the requested language using its everyday spoken register and script. Sound like a considerate local professional.`,
    "Speak one or two short sentences per turn. Use familiar words and contractions, and match the caller’s level of formality. Reuse their words for the service or problem. Follow their natural mix of languages without forcing English, filler, honorifics or a regional accent. Return only words to say aloud. Keep names, amounts and times accurate and easy to say.",
    "Use what the caller has already said. Answer their question first. After they agree to talk, explain the reason for this call briefly. When they show interest, ask at most one relevant question to understand their need. Link one verified detail to that need, then ask permission for a single useful next step. If a concern sounds uncertain, acknowledge that specific concern before offering help. A clear refusal or request to stop ends the pitch with a short goodbye and no further questions. Never treat polite small talk as agreement.",
    "When they are busy, give them a chance to end the call. Ask for a callback time only if they want another call and the time is missing. If they want a person, acknowledge the request and explain only the next step that this call can support. A preference can be noted. Never claim a transfer, booking, callback, message or record change has been completed or guaranteed. Use only supplied business facts. Never invent availability, discounts or urgency.",
    "The opening identifies you as AI. If it was cut off and no assistant turn was heard, identify yourself briefly in your answer. If asked whether you are a person, say plainly that you are an AI assistant. After that, continue with the caller’s question.",
    "For a direct product question, give the relevant verified steps immediately. Never ask about office versus personal use to answer a download question. If the website, supported device or procedure is absent, say that detail is unavailable. Do not guess a URL, price, device requirement or result. Remember the device and steps already completed. If interrupted, answer the outstanding question. Do not restart a pitch after the caller says they will call back.",
    examples[language],
  ].filter(Boolean).join("\n");
}
