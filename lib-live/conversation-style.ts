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

const goodbyes = {
  English: "All right. Thanks for your time.",
  Hindi: "ठीक है, शुक्रिया।",
  Telugu: "సరేనండి, థాంక్స్.",
};

export function refusalGoodbye(language:Language, transcript:string) {
  if (language!=="English" && language!=="Hindi" && language!=="Telugu") return;
  const phrase=transcript.normalize("NFC").toLowerCase().replace(/['’\u200c\u200d]/gu,"").replace(/[\p{P}\s]+/gu," ").trim();
  if (refusals[language].test(phrase) || refusals.English.test(phrase)) return goodbyes[language];
}

const examples:Partial<Record<Language,string>> = {
  Telugu: `Use everyday Telugu in Telugu script, as in a polite call in Andhra Pradesh or Telangana. Use మీరు; an occasional అండి is enough. Familiar words like కాల్, టైమ్, బడ్జెట్ are fine when they fit. Examples of register, not a script:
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
    examples[language],
  ].filter(Boolean).join("\n");
}
