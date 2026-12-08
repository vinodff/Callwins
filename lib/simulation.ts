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
  English: ["Hello, I’m the AI assistant.", "Do you have a minute?", "Yes, I’d like to know a little more.", "Can you call after six?", "No thanks, I’ll leave it."],
  Hindi: ["नमस्ते! मैं एआई असिस्टेंट हूँ।", "एक मिनट बात हो सकती है?", "हाँ, थोड़ा और बताइए।", "अभी थोड़ा बिज़ी हूँ। छह बजे के बाद फ़ोन करेंगे?", "नहीं, अभी नहीं चाहिए।"],
  Telugu: ["హలో అండి! నేను ఏఐ అసిస్టెంట్‌ని.", "ఒక్క నిమిషం మాట్లాడొచ్చా?", "ఆ, చెప్పండి. ఇంకొంచెం తెలుసుకోవాలి.", "ఇప్పుడు కాస్త బిజీగా ఉన్నాను. ఆరు దాటాక కాల్ చేస్తారా?", "వద్దండి, ఇప్పుడు అవసరం లేదు."],
  Tamil: ["வணக்கம், நான் ஏஐ உதவியாளர்.", "இப்போது பேசலாமா?", "ஆம், மேலும் விவரங்களை அனுப்புங்கள்.", "ஆறு மணிக்குப் பிறகு அழைக்க முடியுமா?", "வேண்டாம், நன்றி."],
  Kannada: ["ನಮಸ್ಕಾರ, ನಾನು ಎಐ ಸಹಾಯಕ.", "ಈಗ ಮಾತನಾಡಬಹುದೇ?", "ಹೌದು, ಹೆಚ್ಚಿನ ವಿವರಗಳನ್ನು ಕಳುಹಿಸಿ.", "ಆರು ಗಂಟೆಯ ನಂತರ ಕರೆ ಮಾಡುತ್ತೀರಾ?", "ಬೇಡ, ಧನ್ಯವಾದ."],
  Malayalam: ["നമസ്കാരം, ഞാൻ എഐ അസിസ്റ്റന്റാണ്.", "ഇപ്പോൾ സംസാരിക്കാമോ?", "അതെ, കൂടുതൽ വിവരങ്ങൾ അയയ്ക്കൂ.", "ആറ് മണിക്ക് ശേഷം വിളിക്കാമോ?", "ഇപ്പോൾ വേണ്ട, നന്ദി."],
  Marathi: ["नमस्कार, मी एआय असिस्टंट आहे.", "आत्ता बोलायला वेळ आहे का?", "हो, थोडं अजून सांगा.", "सहानंतर फोन कराल का?", "नको, धन्यवाद."],
};
const summaries: Record<Outcome, string> = {
  interested: "Requested more information.", callback: "Asked for a callback.", declined: "Declined further information.", "no-answer": "The simulated call was unanswered.",
};

const propertyPractice={
  Telugu:{
    subject:(name:string,location:string)=>`${location}లో ఉన్న ${name} గురించి.`,
    interested:"మేము ఎనభై లక్షల లోపు చూస్తున్నాం. ఈ వీకెండ్ వచ్చి చూడొచ్చా?",
    callback:"ఇప్పుడు కుదరదండి. రేపు సాయంత్రం ఆరు దాటాక కాల్ చేస్తారా?",
    visit:"ఈ వీకెండ్ టైమ్ ఉందేమో టీమ్‌ని అడగమంటారా?",
    yes:"ఆ, అడిగి చెప్పండి.",
    later:"సరేనండి, రేపు సాయంత్రం ఆరు దాటాక అని టీమ్‌కి చెప్తాను.",
  },
  Hindi:{
    subject:(name:string,location:string)=>`${location} में ${name} की बात करनी थी।`,
    interested:"हम अस्सी लाख तक का फ्लैट देख रहे हैं। इस वीकेंड आकर देख सकते हैं?",
    callback:"अभी मीटिंग में हूँ। कल शाम छह बजे के बाद फ़ोन करेंगे?",
    visit:"इस वीकेंड कब समय है, टीम से पूछ लूँ?",
    yes:"हाँ, पता करके बताइए।",
    later:"ठीक है, कल शाम छह बजे के बाद। टीम के लिए यही समय लिख लूँगी।",
  },
  English:{
    subject:(name:string,location:string)=>`It’s about ${name} in ${location}.`,
    interested:"My budget is ₹80 lakh. Could I visit this weekend?",
    callback:"Could you call tomorrow after 6 pm?",
    visit:"Shall I ask the team which times are open this weekend?",
    yes:"Yes, please check.",
    later:"Tomorrow after six. I’ll note that for the team.",
  },
} as const;
type TalkingPoints = [string, string, string, string, string];
// Opening lines for inbound calls, requested callbacks, appointments, renewals and enquiries.
const topics: Record<Language, TalkingPoints> = {
  English: ["Thank you for calling. How can I help?", "You asked us to call you back.", "I’m calling about an appointment.", "I’m calling about your renewal.", "I’m following up on your enquiry."],
  Hindi: ["बताइए, कैसे मदद करूँ?", "आपने बाद में फ़ोन करने को कहा था।", "अपॉइंटमेंट की बात करनी थी।", "रिन्यूअल की बात करनी थी।", "आपने जो पूछा था, उसी बारे में फ़ोन है।"],
  Telugu: ["చెప్పండి, ఏం కావాలి?", "మీరు తర్వాత కాల్ చేయమన్నారు.", "అపాయింట్‌మెంట్ గురించి కాల్ చేశాను.", "రెన్యూవల్ గురించి కాల్ చేశాను.", "మీరు అడిగిన విషయం గురించి కాల్ చేశాను."],
  Tamil: ["சொல்லுங்க, என்ன உதவி வேணும்?", "திரும்ப அழைக்கச் சொன்னீங்க.", "அப்பாயின்ட்மென்ட் பற்றிப் பேச அழைத்தேன்.", "ரினியூவல் பற்றிப் பேச அழைத்தேன்.", "நீங்க கேட்ட விவரம் பற்றிப் பேச அழைத்தேன்."],
  Kannada: ["ಹೇಳಿ, ಏನು ಸಹಾಯ ಬೇಕು?", "ಮತ್ತೆ ಕರೆ ಮಾಡಲು ಹೇಳಿದ್ರಿ.", "ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್ ಬಗ್ಗೆ ಕರೆ ಮಾಡಿದ್ದೇನೆ.", "ರಿನ್ಯೂವಲ್ ಬಗ್ಗೆ ಕರೆ ಮಾಡಿದ್ದೇನೆ.", "ನೀವು ಕೇಳಿದ ವಿಷಯದ ಬಗ್ಗೆ ಕರೆ ಮಾಡಿದ್ದೇನೆ."],
  Malayalam: ["പറയൂ, എന്താണ് അറിയേണ്ടത്?", "പിന്നെ വിളിക്കാമോ എന്ന് ചോദിച്ചിരുന്നു.", "അപ്പോയിന്റ്മെന്റിനെക്കുറിച്ചാണ് വിളിച്ചത്.", "റിന്യൂവലിനെക്കുറിച്ചാണ് വിളിച്ചത്.", "നിങ്ങൾ ചോദിച്ച കാര്യത്തെക്കുറിച്ചാണ് വിളിച്ചത്."],
  Marathi: ["सांगा, काय मदत करू?", "तुम्ही नंतर फोन करायला सांगितलं होतं.", "अपॉइंटमेंटबद्दल फोन आहे.", "रिन्यूअलबद्दल फोन आहे.", "तुम्ही विचारलं होतं त्याबद्दल फोन आहे."],
};

const replies:Record<Language,Record<Exclude<Outcome,"no-answer">,string>>={
  English:{interested:"Of course. What would you like to know first?",callback:"After six, got it. Thanks for your time.",declined:"Understood. Thanks for taking the call."},
  Hindi:{interested:"ज़रूर। पहले क्या जानना चाहेंगे?",callback:"ठीक है, छह बजे के बाद। शुक्रिया।",declined:"ठीक है जी। शुक्रिया।"},
  Telugu:{interested:"సరే అండి. ముందు ఏ విషయం తెలుసుకోవాలనుకుంటున్నారు?",callback:"ఆరు దాటాక అన్నమాట. సరేనండి.",declined:"సరేనండి. థాంక్స్."},
  Tamil:{interested:"சரி. முதலில் எதைப் பற்றித் தெரிஞ்சுக்கணும்?",callback:"சரி, ஆறு மணிக்குப் பிறகு. நன்றி.",declined:"சரி, நன்றி."},
  Kannada:{interested:"ಸರಿ. ಮೊದಲು ಯಾವ ವಿಷಯ ತಿಳಿದುಕೊಳ್ಳಬೇಕು?",callback:"ಸರಿ, ಆರು ಗಂಟೆಯ ನಂತರ. ಧನ್ಯವಾದ.",declined:"ಸರಿ, ಧನ್ಯವಾದ."},
  Malayalam:{interested:"ശരി. ആദ്യം എന്താണ് അറിയേണ്ടത്?",callback:"ശരി, ആറ് മണിക്ക് ശേഷം. നന്ദി.",declined:"ശരി, നന്ദി."},
  Marathi:{interested:"नक्की. आधी काय जाणून घ्यायला आवडेल?",callback:"ठीक आहे, सहानंतर. धन्यवाद.",declined:"ठीक आहे, धन्यवाद."},
};

export const simulatedProvider: CallProvider = {
  simulate({ agent, contact, direction, source, campaignId, scenario, attempt, previous, signingSecret }) {
    const index = createHash("sha256").update(contact.phone + agent.id + ":" + attempt).digest()[0];
    const outcome = scenario ?? outcomes[index % outcomes.length];
    const lines = script[agent.language];
    const phrases = topics[agent.language];
    const booking = /book|schedule|visit|viewing|appointment|रियल|अपॉइंटमेंट/i.test(agent.brief);
    const renewal = /renew|payment|remind|collection|emi|भुगतान/i.test(agent.brief);
    const property=agent.property;
    const language=agent.language;
    const practice=property && (language==="English" || language==="Telugu" || language==="Hindi") ? propertyPractice[language] : undefined;
    const topic=practice && property ? practice.subject(property.name,property.location) : phrases[booking ? 2 : renewal ? 3 : 4];
    const opening=direction==="inbound" ? [lines[0],phrases[0]] :
      [lines[0],...(previous?.outcome==="callback" ? [phrases[1]] : []),topic,lines[1]];
    const transcript: Call["transcript"] = outcome==="no-answer" ? [] : [
      {speaker:"Agent",text:opening.join(" ")},
      {speaker:"Contact",text:lines[outcomes.indexOf(outcome)+2]},
      {speaker:"Agent",text:replies[language][outcome]},
    ];
    let propertyDetails:Call["propertyDetails"];
    let summary=summaries[outcome];
    if (property && practice && (outcome==="interested" || outcome==="callback")) {
      transcript[1].text=practice[outcome];
      transcript[2].text=outcome==="callback" ? practice.later : practice.visit;
      if (outcome==="interested") transcript.push({speaker:"Contact",text:practice.yes});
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
