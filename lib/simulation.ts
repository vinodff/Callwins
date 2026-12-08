import { createHash, createHmac, randomUUID } from "node:crypto";
import { outcomes, type Agent, type Call, type Contact, type Direction, type Language, type Outcome } from "./types";

interface CallRequest {
  agent: Agent; contact: Contact; direction: Direction; source: Call["source"]; campaignId?: string; scenario?: Outcome; attempt: number;
  previous?: Call; signingSecret: string;
}
/** A provider returns a call record. The local provider never contacts a carrier. */
export interface CallProvider { simulate(request: CallRequest): Call }

type Lines = [string, string, string, string, string];
const script: Record<Language, Lines> = {
  English: ["Hello", "Is this a good time to speak?", "Yes, please send me more details.", "Please call me back later.", "Thank you, I am not interested."],
  Hindi: ["नमस्ते", "क्या अभी बात करने का अच्छा समय है?", "हाँ, मुझे और जानकारी भेजिए।", "मुझे थोड़ी देर बाद फ़ोन कीजिए।", "धन्यवाद, मुझे रुचि नहीं है।"],
  Tamil: ["வணக்கம்", "இப்போது பேசலாமா?", "ஆம், மேலும் விவரங்களை அனுப்புங்கள்.", "பிறகு அழைக்கவும்.", "நன்றி, எனக்கு ஆர்வம் இல்லை."],
  Telugu: ["నమస్కారం", "ఇప్పుడు మాట్లాడవచ్చా?", "అవును, మరిన్ని వివరాలు పంపండి.", "దయచేసి తర్వాత కాల్ చేయండి.", "ధన్యవాదాలు, నాకు ఆసక్తి లేదు."],
  Kannada: ["ನಮಸ್ಕಾರ", "ಈಗ ಮಾತನಾಡಬಹುದೇ?", "ಹೌದು, ಹೆಚ್ಚಿನ ವಿವರಗಳನ್ನು ಕಳುಹಿಸಿ.", "ದಯವಿಟ್ಟು ನಂತರ ಕರೆ ಮಾಡಿ.", "ಧನ್ಯವಾದಗಳು, ನನಗೆ ಆಸಕ್ತಿ ಇಲ್ಲ."],
  Malayalam: ["നമസ്കാരം", "ഇപ്പോൾ സംസാരിക്കാമോ?", "അതെ, കൂടുതൽ വിവരങ്ങൾ അയയ്ക്കൂ.", "ദയവായി പിന്നീട് വിളിക്കൂ.", "നന്ദി, എനിക്ക് താൽപര്യമില്ല."],
  Marathi: ["नमस्कार", "आत्ता बोलायला वेळ आहे का?", "हो, कृपया अधिक माहिती पाठवा.", "कृपया नंतर फोन करा.", "धन्यवाद, मला स्वारस्य नाही."],
};
const summaries: Record<Outcome, string> = {
  interested: "Requested more information.", callback: "Asked for a callback.", declined: "Declined further information.", "no-answer": "The simulated call was unanswered.",
};

const propertyPractice={
  Telugu:{
    qualify:"మీ బడ్జెట్ ఎంత? ప్రాజెక్ట్ చూడటానికి మీకు ఎప్పుడు వీలవుతుంది?",
    interested:"నా బడ్జెట్ 80 లక్షలు. ఈ వారాంతంలో వచ్చి చూడగలనా?",
    callback:"రేపు సాయంత్రం ఆరు గంటల తర్వాత కాల్ చేయండి.",
    next:"మీకు అనుకూలమైన సమయాన్ని మా బృందానికి తెలియజేస్తాను.",
  },
  English:{
    qualify:"What budget are you working with, and when could you come for a visit?",
    interested:"My budget is ₹80 lakh. Could I visit this weekend?",
    callback:"Could you call tomorrow after 6 pm?",
    next:"I’ll pass your preferred time to the team.",
  },
} as const;
type TalkingPoints = [string, string, string, string, string];
// Opening lines for inbound calls, requested callbacks, appointments, renewals and enquiries.
const topics: Record<Language, TalkingPoints> = {
  English: ["Thank you for calling.", "You asked us to call you back.", "Can we arrange an appointment?", "Can we discuss your upcoming renewal?", "May I follow up on your enquiry?"],
  Hindi: ["फ़ोन करने के लिए धन्यवाद।", "आपने वापस फ़ोन करने को कहा था।", "क्या हम मिलने का समय तय करें?", "क्या हम आपके नवीनीकरण के बारे में बात करें?", "क्या हम आपकी पूछताछ पर बात कर सकते हैं?"],
  Tamil: ["அழைத்ததற்கு நன்றி.", "மீண்டும் அழைக்கச் சொன்னீர்கள்.", "சந்திப்புக்கு நேரம் ஒதுக்கலாமா?", "புதுப்பிப்பு பற்றி பேசலாமா?", "உங்கள் விசாரணை பற்றி பேசலாமா?"],
  Telugu: ["కాల్ చేసినందుకు ధన్యవాదాలు.", "తర్వాత కాల్ చేయమని అడిగారు.", "అపాయింట్మెంట్ ఏర్పాటు చేద్దామా?", "రెన్యూవల్ గురించి మాట్లాడవచ్చా?", "మీ విచారణ గురించి మాట్లాడవచ్చా?"],
  Kannada: ["ಕರೆ ಮಾಡಿದ್ದಕ್ಕೆ ಧನ್ಯವಾದಗಳು.", "ಮತ್ತೆ ಕರೆ ಮಾಡಲು ಕೇಳಿದ್ದೀರಿ.", "ಭೇಟಿಯ ಸಮಯ ನಿಗದಿಪಡಿಸೋಣವೇ?", "ನವೀಕರಣದ ಬಗ್ಗೆ ಮಾತನಾಡಬಹುದೇ?", "ನಿಮ್ಮ ವಿಚಾರಣೆಯ ಬಗ್ಗೆ ಮಾತನಾಡಬಹುದೇ?"],
  Malayalam: ["വിളിച്ചതിന് നന്ദി.", "വീണ്ടും വിളിക്കാൻ ആവശ്യപ്പെട്ടിരുന്നു.", "കൂടിക്കാഴ്ചയ്ക്കുള്ള സമയം നിശ്ചയിക്കാമോ?", "പുതുക്കലിനെക്കുറിച്ച് സംസാരിക്കാമോ?", "നിങ്ങളുടെ അന്വേഷണത്തെക്കുറിച്ച് സംസാരിക്കാമോ?"],
  Marathi: ["फोन केल्याबद्दल धन्यवाद.", "तुम्ही पुन्हा फोन करायला सांगितले होते.", "आपण भेटीची वेळ ठरवू या का?", "नूतनीकरणाबद्दल बोलू या का?", "तुमच्या चौकशीबद्दल बोलू या का?"],
};

export const simulatedProvider: CallProvider = {
  simulate({ agent, contact, direction, source, campaignId, scenario, attempt, previous, signingSecret }) {
    const index = createHash("sha256").update(contact.phone + agent.id + ":" + attempt).digest()[0];
    const outcome = scenario ?? outcomes[index % outcomes.length];
    const lines = script[agent.language];
    const phrases = topics[agent.language];
    const booking = /book|schedule|visit|viewing|appointment|रियल|अपॉइंटमेंट/i.test(agent.brief);
    const renewal = /renew|payment|remind|collection|emi|भुगतान/i.test(agent.brief);
    const opening = direction === "inbound" ? phrases[0] : previous?.outcome === "callback" ? phrases[1] : lines[1];
    const topic = phrases[booking ? 2 : renewal ? 3 : 4];
    const transcript: Call["transcript"] = outcome === "no-answer" ? [] : [
      { speaker: "Agent", text: `${lines[0]} ${contact.name}. ${opening} ${topic}` },
      { speaker: "Contact", text: lines[outcomes.indexOf(outcome) + 2] },
    ];
    const property=agent.property;
    const practice=agent.language==="English" || agent.language==="Telugu" ? propertyPractice[agent.language] : undefined;
    let propertyDetails:Call["propertyDetails"];
    let summary=summaries[outcome];
    if (property && practice && (outcome==="interested" || outcome==="callback")) {
      transcript[0].text=`${lines[0]} ${contact.name}. ${opening} ${property.name}, ${property.location}. ${practice.qualify}`;
      transcript[1].text=practice[outcome];
      transcript.push({speaker:"Agent",text:practice.next});
      propertyDetails=outcome==="interested" ? {budget:"₹80 lakh",preferredVisit:"This weekend"} : {callbackTime:"Tomorrow after 6 pm"};
      summary=outcome==="interested" ? "Sample buyer has a ₹80 lakh budget and asked about a weekend visit." : "Sample buyer requested a callback tomorrow after 6 pm.";
    }
    const actions: NonNullable<Call["actions"]> = [{type:"crm",detail:"Prepared a contact outcome update",simulated:true}];
    if (outcome === "interested" && booking) actions.push({type:"calendar",detail:"Prepared a suggested booking",simulated:true});
    if (outcome === "interested" && /send|whatsapp|message/i.test(agent.brief)) actions.push({type:"whatsapp",detail:"Prepared a follow-up message",simulated:true});
    if (outcome === "interested" && /transfer|handoff|hand over/i.test(agent.brief)) actions.push({type:"transfer",detail:"Prepared a handoff to a teammate",simulated:true});
    const id = randomUUID();
    const payload = JSON.stringify({event:"call.simulated",callId:id,agentId:agent.id,contactId:contact.id,direction,outcome,simulated:true});
    return {
      id, agentId: agent.id, agentName: agent.name, contactId: contact.id, name: contact.name, phone: contact.phone,
      language: agent.language, direction, source, campaignId, outcome, simulated: true, createdAt: new Date().toISOString(),
      duration: outcome === "no-answer" ? 0 : 20 + index % 94, transcript, summary,
      previousCallId:previous?.id,brief:agent.brief,property,propertyDetails,actions,webhook:{payload,signature:"sha256="+createHmac("sha256",signingSecret).update(payload).digest("hex"),delivered:false},
    };
  },
};
