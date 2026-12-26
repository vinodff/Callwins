import { randomUUID } from "node:crypto";
import { productTopics, type ProductTopic } from "../lib/product-facts";
import type { Language } from "../lib/types";
import { productIntent } from "./product-dialogue";
import type { ChatTurn } from "./speech";

export type CallFollowupGrant = {token:string; whatsapp:boolean; visits:boolean};
export type CallFollowupAction = "whatsapp.send" | "visit.options" | "visit.change.options" | "visit.confirm" | "visit.change.confirm";
export type CallFollowupRequest = {token:string; action:CallFollowupAction; slotId?:string; stepId:string;
  consent?:true; confirmedAt?:number; language?:Language; topics?:ProductTopic[]};
type FollowupContext = {language?:Language;topic?:string;turns?:readonly {speaker:string;text:string;actionReply?:boolean}[]};
type Offer = {id:string; startsAt:string};
type ActionStatus = "accepted" | "sending" | "booked" | "rescheduled" | "already-booked" |
  "conflict" | "unavailable" | "blocked" | "failed" | "unknown" | "options";
export type CallFollowupResponse = {status: ActionStatus; slots?: Offer[]; startsAt?:string; priceWithheld?:boolean};
export type RunCallFollowup = (request:CallFollowupRequest,signal:AbortSignal)=>Promise<CallFollowupResponse>;
type ActionReply = {text:string;heard?:()=>void};

const tokenPattern=/^[A-Za-z0-9_.-]{1,4096}$/;
export function readCallFollowupGrant(value:unknown):CallFollowupGrant|null {
  if (!value || typeof value!=="object" || Array.isArray(value)) return null;
  const {token,whatsapp,visits}=value as Partial<CallFollowupGrant>;
  if (typeof token!=="string" || !tokenPattern.test(token) || typeof whatsapp!=="boolean" ||
      typeof visits!=="boolean" || (!whatsapp && !visits)) return null;
  return {token,whatsapp,visits};
}

const knownStatuses = new Set<ActionStatus>(["accepted","sending","booked","rescheduled","already-booked","conflict","unavailable","blocked","failed","unknown","options"]);
function validTime(value:unknown):value is string {
  return typeof value==="string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) && Number.isFinite(Date.parse(value));
}
function readResponse(value:unknown):CallFollowupResponse {
  if (!value || typeof value!=="object") return {status:"unknown"};
  const {status,startsAt,slots,priceWithheld}=value as Partial<CallFollowupResponse>;
  if (!status || !knownStatuses.has(status)) return {status:"unknown"};
  return {
    status,
    ...(priceWithheld===true ? {priceWithheld:true} : {}),
    ...(validTime(startsAt) ? {startsAt} : {}),
    ...(status==="options" && Array.isArray(slots) ? {
      slots:slots.slice(0,5).filter(slot=>slot && typeof slot.id==="string" && tokenPattern.test(slot.id) && validTime(slot.startsAt)),
    } : {}),
  };
}

export function callbackRunner(address:string | undefined,token:string,send:typeof fetch=fetch):RunCallFollowup|undefined {
  if (!address?.trim()) return;
  const url=new URL(address);
  const local=["localhost","127.0.0.1","[::1]"].includes(url.hostname);
  if ((url.protocol!=="https:" && !(url.protocol==="http:" && local)) ||
      url.username || url.password || url.search || url.hash) throw Error("Invalid live call actions URL.");
  return async (request,signal)=>{
    try {
      const result=await send(url,{
        method:"POST",redirect:"error",cache:"no-store",signal:AbortSignal.any([signal,AbortSignal.timeout(12_000)]),
        headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
        body:JSON.stringify(request),
      });
      if (result.status===409) return {status:"conflict"};
      if ([401,403,404].includes(result.status)) return {status:"unavailable"};
      return result.ok ? readResponse(await result.json()) : {status:"unknown"};
    } catch {return {status:"unknown"};}
  };
}

type Copy = {
  askWhatsApp:string; whatsappAccepted:string; whatsappUnconfirmed:string; whatsappUnavailable:string;
  whatsappAlreadyRequested:string; whatsappAlternative:string; priceWithheld:string;
  offerSite:string; messageOnly:string; cannotSend:string; confirmWithLink:string; canRequest:string;
  offer:(time:string,changing:boolean)=>string; booked:(time:string,changed:boolean)=>string;
  visitUnavailable:string; visitConflict:string; visitUnconfirmed:string; noConsent:string;
};
const supported = ["English","Telugu","Hindi"] as const;
type SupportedLanguage = typeof supported[number];
const copy:Record<SupportedLanguage,Copy>={
  English:{
    offerSite:"Would you like me to say the website name?",
    messageOnly:"I won’t read the link aloud. I can’t WhatsApp it from this call.",
    cannotSend:"No, I can’t send a WhatsApp message from this call.",
    confirmWithLink:"The message includes the website link. Is that okay to send to this number on WhatsApp?",
    canRequest:"Yes, I can request that.",
    askWhatsApp:"Can I WhatsApp the website link with the details to this number?",
    whatsappAccepted:"WhatsApp has accepted the message. You can check your WhatsApp.",
    whatsappAlreadyRequested:"WhatsApp already accepted the request. I can’t resend it during this call.",
    whatsappAlternative:"Here’s the website again.",
    priceWithheld:"I left out the price until it’s confirmed. Our team can check it for you.",
    whatsappUnconfirmed:"I can’t confirm whether the WhatsApp message went through.",
    whatsappUnavailable:"The WhatsApp link isn’t available from this call.",
    offer:(time,changing)=>changing ? `May I move your site visit to ${time}, India time?` : `May I book your site visit for ${time}, India time?`,
    booked:(time,changed)=>changed ? `Your site visit has been moved to ${time}, India time.` : `Your site visit is booked for ${time}, India time.`,
    visitUnavailable:"I can’t offer a site-visit time on this call. The team can check availability.",
    visitConflict:"That time is no longer available. The team can check another time with you.",
    visitUnconfirmed:"I couldn’t confirm that change. The team can check your booking.",
    noConsent:"All right. What else can I help with?",
  },
  Telugu:{
    offerSite:"వెబ్‌సైట్ పేరు చెప్పనా?",
    messageOnly:"సరే, లింక్ చదవను. మీకు వాట్సాప్‌లోనే కావాలి కదా. అదిప్పుడు కుదరట్లేదు.",
    cannotSend:"పంపలేనండి, సారీ.",
    confirmWithLink:"లింక్ చదవను. వాట్సాప్ మెసేజ్‌లో మాత్రం లింక్ కూడా ఉంటుంది. ఈ నంబర్‌కే పంపనా?",
    canRequest:"పంపొచ్చండి.",
    askWhatsApp:"డీటెయిల్స్‌తో పాటు వెబ్‌సైట్ లింక్ ఈ నంబర్‌కే వాట్సాప్‌లో పంపనా అండి?",
    whatsappAccepted:"ఈ నంబర్‌కే రిక్వెస్ట్ వాట్సాప్‌కి వెళ్లింది. ఒక్కసారి చెక్ చేస్తారా?",
    whatsappAlreadyRequested:"రిక్వెస్ట్ వాట్సాప్‌కి వెళ్లిందండి. మళ్లీ పంపడం కుదరట్లేదు.",
    whatsappAlternative:"లింక్ మళ్లీ చెప్తానండి.",
    priceWithheld:"ప్రైస్ ఇంకా కన్ఫర్మ్ కాలేదని పెట్టలేదు. అది మా టీమ్‌తో చెక్ చేయొచ్చు.",
    whatsappUnconfirmed:"వాట్సాప్ మెసేజ్ వెళ్లిందో లేదో ఇంకా కన్ఫర్మ్ కాలేదండి.",
    whatsappUnavailable:"ఈ కాల్ నుంచి వాట్సాప్‌లో పంపలేనండి.",
    offer:(time,changing)=>changing ? `మీ సైట్ విజిట్‌ని ${time}, ఇండియా టైమ్‌కి మార్చనా అండి?` : `ఇండియా టైమ్ ప్రకారం ${time} సైట్ విజిట్ బుక్ చేయనా అండి?`,
    booked:(time,changed)=>changed ? `మీ సైట్ విజిట్ ${time}, ఇండియా టైమ్‌కి మార్చాను అండి.` : `మీ సైట్ విజిట్ ${time}, ఇండియా టైమ్‌కి బుక్ అయింది అండి.`,
    visitUnavailable:"ఈ కాల్‌లో సైట్ విజిట్ టైమ్ చెప్పడం కుదరట్లేదు అండి. టీమ్ చెక్ చేయగలదు.",
    visitConflict:"ఆ టైమ్ ఇప్పుడు ఖాళీగా లేదండి. టీమ్‌తో ఇంకో టైమ్ చూసుకోవచ్చు.",
    visitUnconfirmed:"ఆ బుకింగ్ కన్ఫర్మ్ కాలేదండి. టీమ్ చెక్ చేయగలదు.",
    noConsent:"సరేనండి, వదిలేద్దాం.",
  },
  Hindi:{
    offerSite:"वेबसाइट का नाम बता दूँ?",
    messageOnly:"लिंक नहीं पढ़ूँगी। इस कॉल से WhatsApp पर भेज नहीं सकती।",
    cannotSend:"नहीं, इस कॉल से WhatsApp पर भेज नहीं सकती।",
    confirmWithLink:"WhatsApp मैसेज में लिंक भी जाता है। इसी नंबर पर भेज दूँ?",
    canRequest:"हाँ, मैं अनुरोध कर सकती हूँ।",
    askWhatsApp:"इसी नंबर पर डिटेल्स के साथ वेबसाइट का लिंक WhatsApp कर दूँ?",
    whatsappAccepted:"लिंक भेजने की रिक्वेस्ट WhatsApp तक पहुँच गई है। अपने मैसेज देख लीजिए।",
    whatsappAlreadyRequested:"WhatsApp ने रिक्वेस्ट ले ली है। इस कॉल में दोबारा नहीं भेज सकती।",
    whatsappAlternative:"वेबसाइट का पता फिर से बता देती हूँ।",
    priceWithheld:"दाम अभी पक्के नहीं हैं, इसलिए मैंने उन्हें शामिल नहीं किया। हमारी टीम चेक करके बता सकती है।",
    whatsappUnconfirmed:"WhatsApp मैसेज गया या नहीं, अभी कन्फर्म नहीं है।",
    whatsappUnavailable:"इस कॉल से WhatsApp लिंक भेजने की सुविधा अभी नहीं है।",
    offer:(time,changing)=>changing ? `क्या आपकी साइट विज़िट ${time}, भारतीय समय पर कर दूँ?` : `क्या ${time}, भारतीय समय पर आपकी साइट विज़िट बुक कर दूँ?`,
    booked:(time,changed)=>changed ? `आपकी साइट विज़िट अब ${time}, भारतीय समय पर है।` : `आपकी साइट विज़िट ${time}, भारतीय समय पर बुक हो गई है।`,
    visitUnavailable:"इस कॉल पर साइट विज़िट का समय नहीं बता पा रहा हूँ। टीम समय देख सकती है।",
    visitConflict:"वो समय अब खाली नहीं है। टीम आपके साथ कोई और समय देख सकती है।",
    visitUnconfirmed:"बुकिंग कन्फर्म नहीं हो पाई। टीम इसे देख सकती है।",
    noConsent:"ठीक है। और किसी चीज़ में मदद चाहिए?",
  },
};

function followupWords(text:string) {
  return text.normalize("NFC").toLowerCase().replace(/[\u200c\u200d]/gu,"").replace(/[\p{P}\s]+/gu," ").trim();
}

const visitName="(?:site visit|site viewing|साइट विज़िट|साइट विजिट|సైట్ విజిట్)";
const changeVisit=new RegExp(`^(?:please )?(?:(?:reschedule|move|change)(?: my| the)? ${visitName}|(?:मेरी )?${visitName}(?: का समय)? बदल (?:दीजिए|दें|दो)|(?:నా )?${visitName}(?: టైమ్)? (?:మార్చండి|మార్చగలరా))(?: please| అండి| जी)?$`,"u");
const bookVisit=new RegExp(`^(?:please )?(?:(?:book|schedule|arrange)(?: a| my| the)? ${visitName}|(?:can you|i want to|i would like to) book(?: a| my| the)? ${visitName}|(?:मेरी )?${visitName} बुक (?:कीजिए|करें|कर दीजिए)|(?:ఒక )?${visitName} (?:బుక్ చేయండి|బుక్ చేస్తారా))(?: please| అండి| जी)?$`,"u");

const channel=/^(?:whats?app|వాట్సాప్|వాట్సప్|వాట్సాపు|వాట్సప్పు|వాట్స్అప్|व्हाट्सऐप|व्हाट्सएप|वॉट्सऐप)(?:లో|కి|కు|లోనే|lo|ki|pe)?$/u;
const material=/^(?:link|website|site|details?|message|info|information|pricing|prices?|plans?|installation|setup|steps|windows|mac|download|features|minutes?|వెబ్సైట్|లింక్|డ[ిీ]ట[ెే]యిల్స్|డీటేల్స్|వివరాలు|మెసేజ్|ప్రైస్|ప్లాన్స్|ధరలు?|ఇన్స్టాలేషన్|విండోస్|మ్యాక్|డౌన్లోడ్|ఫీచర్స్|మినిట్స్|लिंक|वेबसाइट|डिटेल्स|मैसेज|जानकारी|कीमत|प्लान|इंस्टॉलेशन|डाउनलोड)$/u;
const sendVerb=/^(?:send|share|పంప(?:ు|ండి|ండీ|ిం?చండి|గలవా|గలరా|ు?తారా|ు?తావా|ి?స్తావా|ి?స్తారా)|పెట్టు|పెట్టండి|పెట్టగలరా|పెట్టగలవా|పెట్టవా|పంపించగలరా|పెడతారా|పెడతావా|pamp(?:u|andi|istava|istara|agalara)|pett(?:u|andi|ava)|pedat(?:ara|ava)|भेजिए|भेजें|भेजो|भेज|bhej)$/u;
const modifier=/^(?:please|pls|the|me|on|via|by|over|some|more|a|all|and|yes|it|నాకు|నా|లో|కి|కు|ఒక్క?సారి|ఒకసారి|అండి|అండీ|సార్|ప్లీజ్|అవును|సరే|పాటు|naaku|naku|lo|ki|andi|okkasari|मुझे|पर|का|जी|दीजिए|दो|दें|pe|par|do|mujhe)$/u;
const declineMessage=/(?:^| )(?:no|not|never|don t|dont|cancel|stop|వద్దు|వద్దండి|వద్దండీ|పంపకండి|పంపొద్దు|పంపించొద్దు|పెట్టొద్దు|vaddu|oddu|मत|नहीं|nahi)(?= |$)/u;
const declineSite=/^(?:(?:వద్దు|వద్దండి|లేదు|నాకు|అండి) )*(?:లింక్|వెబ్సైట్|link)(?: పేరు)? (?:వద్దు|వద్దండి|చెప్పొద్దు|చెప్పకండి|చదవొద్దు)(?: అండి)?$/u;

// ASR often joins "లో" to the channel or switches scripts mid-request. A noisy
// request can start a clarification, but only a complete, scoped answer can
// confirm a heard offer. Keep this independent of the model's topic selection.
function whatsappIntent(text:string,prompted:boolean,recent=prompted) {
  if (text.length>420) return;
  const normalized=text.replace(/(?:^| )(?:can|could|will|would) you /u," ")
    .replace(/(?:^| )\d{1,3} *(?:minutes?|mins?|మినిట్స్|నిమిషాలు|मिनट)(?= |$)/gu," minutes")
    .replace(/(?:^| )(?:whats app|వాట్స్ యాప్|వాట్స్ ఆప్)(?= |$)/gu," whatsapp")
    .replace(/(?:^| )(?:షేర్|సెండ్|share|send) (?:చేయండి|చేస్తారా|చేస్తావా|cheyy?andi|chestara)(?= |$)/gu," send")
    .trim();
  if (/\p{N}/u.test(normalized)) return;
  const words=normalized.split(" ");
  const named=words.some(word=>channel.test(word));
  if (!named && !prompted && !recent) return;
  // Rejecting a spoken link and asking for a message is a correction, not
  // consent. The connected template itself always contains the website.
  const send=words.some(word=>sendVerb.test(word)) || /(?:^| )whatsapp me(?= |$)/u.test(normalized);
  if (named && send && /(?:లింక్|వెబ్సైట్|link) (?:వద్దు|వద్దండి|చెప్పొద్దు|చెప్పకండి|చదవొద్దు)/u.test(text) &&
      !/పంపక|పంపొద్దు|పెట్టొద్దు|ఇంకో|వేరే|ఫ్రెండ్|another|other number/u.test(text)) return "messageOnly";
  const question=text.replace(/ (?:లేదా|అవునా కాదా|yes or no|or not)(?: చెప్పండి| అండి| please)?$/u,"");
  if (declineMessage.test(question)) return named || prompted ? "decline" : undefined;
  const capability=question!==text || /(?:పంప|పెట్ట|పంపించ)గల(?:రా|వా)(?: |$)|\b(?:can|could) you (?:send|share)\b/u.test(text);
  if ((named || recent) && send && capability) return "capability";
  if (!named && !prompted) return;
  const item=words.some(word=>material.test(word));
  const scoped=words.every(word=>channel.test(word) || material.test(word) || sendVerb.test(word) || modifier.test(word));
  if (named && scoped && send) return "request";
  if (item && scoped) return "clarify";
  // An apparent first-person "I'll send" may be an ASR substitution. Never
  // count it as permission, even if the caller is answering a direct question.
  if (named && item && /(?:^| )(?:పెడతాను|పెడతా|పంపిస్తాను|పంపుతాను)(?= |$)/u.test(text)) return "clarify";
  // A long utterance can ask for the link in the middle of another
  // answer. It can only prompt for permission, never authorize delivery.
  if (named && item && (send || /(?:పెట్ట|పంప|షేర్|సెండ్|కావాలి|పెడత|పంపించ|పెడద|petta|pampa|send|share|भेज)/u.test(text))) {
    if (/(?:ఇంకో|వేరే|వాళ్ల|ఫ్రెండ్|other number|someone else|colleague|another number|दूसरे)/u.test(text)) return;
    return "clarify";
  }
}

// Only allowlisted fact keys cross the voice gateway. Neither a caller's text
// nor the model's reply can become message copy or the destination URL.
function requestedTopics(text:string,context:FollowupContext):ProductTopic[] {
  const history:ChatTurn[]=[];
  const recent:ProductTopic[]=[];
  for (const turn of context.turns?.slice(-20) ?? []) {
    if (turn.speaker==="Contact") {
      if (whatsappIntent(followupWords(turn.text),false)) continue;
      history.push({role:"user",content:turn.text});
      const topic=productIntent(history);
      if (topic && topic!=="website" && topic!=="overview") recent.unshift(topic);
    } else if (turn.speaker==="Agent") {
      history.push({role:"assistant",content:turn.text,actionReply:turn.actionReply});
    }
  }
  const explicit:ProductTopic[]=[];
  for (const clause of text.split(/ (?:and|మరియు|और|తో పాటు) /u)) {
    const topic=productIntent([...history,{role:"user",content:clause}]);
    if (topic && topic!=="website") explicit.push(topic);
    else if (/(?:^| )(?:plans?|minutes?|మినిట్స్|मिनट)(?= |$)/u.test(clause)) explicit.push("pricing");
  }
  if (explicit.length) return [...new Set(explicit)].slice(0,3);
  if (/\bonly\b|మాత్రమే|सिर्फ/u.test(text) && /link|website|లింక్|వెబ్సైట్|लिंक|वेबसाइट/u.test(text)) return ["website"];
  if (context.topic && Object.hasOwn(productTopics,context.topic) && context.topic!=="website") {
    recent.unshift(context.topic as ProductTopic);
  }
  return recent.length ? [...new Set(recent)].slice(0,2) : ["overview"];
}

const yes=/^(?:yes(?: please)?|confirm(?: it)?|हाँ(?: जी)?|हां(?: जी)?|अवश्य|అవును(?: అండి)?|అవునండి|సరే(?: అండి)?|సరేనండి)$/u;
const scopedConfirmation={
  whatsapp:/^(?:(?:yes )?send it(?: to (?:this|the same) number)?|(?:हाँ )?(?:इसी नंबर पर )?भेज (?:दीजिए|दो)|(?:(?:అవును|అవునండి|సరే|సరేనండి|ఓకే|ఓకేనండి) (?:అండి )?)?(?:(?:ఈ|అదే|ఇదే) న[ె]?ంబర్ ?క[ిే] )?(?:పంపండి|పంపించండి|పెట్టండి|పంపండీ|పెట్టండీ)|pampandi)(?: please| जी| అండి)?$/u,
  visit:/^(?:(?:yes )?book it|(?:हाँ )?बुक कर दीजिए|(?:అవును |సరే )?(?:ఆ టైమ్ కి )?బుక్ చేయండి)(?: please| जी| అండి)?$/u,
  change:/^(?:(?:yes )?(?:change|reschedule) it|(?:हाँ )?बदल दीजिए|(?:అవును |సరే )?మార్చండి)(?: please| जी| అండి)?$/u,
};
const no=/^(?:no(?: thanks| thank you)?|another time|can you offer another time|नहीं(?: जी)?|कोई और(?: समय| टाइम)|వద్దు|వద్దండి|కాదు|ఇంకో టైమ్(?: చెప్పండి)?)$/u;
const maxOfferAge=60_000;
// Spoken Telugu often includes a false start before "this number". Match the
// entire utterance. Never discard an unknown word, another recipient or a no.
function sameNumberInstruction(words:string) {
  if (!words || words.length>110) return false;
  const text=words.replace(/^(?:ఆ|అవును|సరే|ఓకే|హా) /u,"")
    .replace(/^(?:ఈ )?(?:ఐ మీన్|i mean) /u,"")
    .replace(/^(?:ఈ నె?ంబర్ )?(?:ఈ ){2,3}/u,"ఈ ");
  return /^(?:(?:ఈ|అదే|ఇదే) నె?ంబర్ ?క[ిే]|దీంట్లోనే|దాంట్లోనే|ఇందులోనే|దీనికే|ఇక్కడే|ఇదే వాట్సాప్లో) (?:పంపు|పంపండి|పంపండీ|పంపించండి|పెట్టు|పెట్టండి|పెట్టండీ)(?: అండి| ప్లీజ్)?$/u.test(text);
}
type Pending = {kind:"whatsapp";stepId:string;expiry:number;topics:ProductTopic[]} |
  {kind:"spokenSite";expiry:number} |
  {kind:"visit"|"change";stepId:string;expiry:number;offers:Offer[]};

export function createCallFollowupDialogue(language:Language,grant:CallFollowupGrant,run:RunCallFollowup,website?:string) {
  if (!Object.hasOwn(copy,language)) return;
  const formatter=(locale:SupportedLanguage)=>new Intl.DateTimeFormat(
    {English:"en-IN",Telugu:"te-IN",Hindi:"hi-IN"}[locale],
    {timeZone:"Asia/Kolkata",weekday:"long",month:"long",day:"numeric",year:"numeric",hour:"numeric",minute:"2-digit"},
  );
  let wording=copy[language as SupportedLanguage];
  let timeFormat=formatter(language as SupportedLanguage);
  let pending:Pending|undefined;
  let turn=0;
  let whatsappStatus:ActionStatus|undefined;
  let acceptedTopics:ProductTopic[]=[];
  let omittedPrice=false;
  let skipSpokenSite=false;
  let recentMessage=false;
  const request=(action:CallFollowupAction,stepId:string,signal:AbortSignal,slotId?:string)=>
    run({token:grant.token,action,stepId,...(slotId ? {slotId} : {})},signal);
  function ask(prompt:Pending,text:string):ActionReply {
    const offered=turn;
    return {text,heard:()=>{if (offered===turn) pending=prompt;}};
  }
  function whatsappReply(status:ActionStatus,repeat=false,statusOnly=false):ActionReply {
    if (status==="accepted" && !repeat) return {text:wording.whatsappAccepted};
    const includeSite=website && !skipSpokenSite && !statusOnly;
    const reply=status==="accepted" ? wording.whatsappAlreadyRequested :
      status==="failed" || status==="blocked" || status==="unavailable"
        ? (repeat && includeSite ? wording.whatsappAlternative : wording.whatsappUnavailable)
        : wording.whatsappUnconfirmed;
    return {text:includeSite ? reply+" "+website : reply};
  }
  async function submitWhatsApp(offer:Extract<Pending,{kind:"whatsapp"}>,signal:AbortSignal):Promise<ActionReply> {
    // The caller may interrupt us while a provider is accepting a request. A
    // timeout isn't proof of rejection, so don't retry it during this call.
    whatsappStatus="sending";
    try {
      const result=await run({token:grant.token,action:"whatsapp.send",stepId:offer.stepId,consent:true,
        confirmedAt:Date.now(),language,topics:offer.topics},signal);
      whatsappStatus=result.status;
      if (whatsappStatus==="accepted") {
        acceptedTopics=offer.topics;
        omittedPrice=result.priceWithheld===true;
      }
      if (whatsappStatus==="accepted" && result.priceWithheld) {
        return {text:wording.whatsappAccepted+" "+wording.priceWithheld};
      }
    } catch {
      whatsappStatus="unknown";
    }
    return whatsappReply(whatsappStatus);
  }
  function confirmExisting(words:string,context:FollowupContext) {
    if (language!=="Telugu" || whatsappStatus!=="accepted") return whatsappReply(whatsappStatus ?? "unknown",true,true);
    const recent=context.turns?.filter(turn=>turn.speaker==="Agent" && turn.actionReply).slice(-4) ?? [];
    const sentTo="అవునండి, మీరు మాట్లాడుతున్న నంబర్‌కే.";
    const contents=omittedPrice ? "ఆ మెసేజ్‌లో లింక్ ఉంది. ప్రైస్ మాత్రం పెట్టలేదు." :
      acceptedTopics.length===1 && acceptedTopics[0]==="website" ? "మీరు అడిగిన వెబ్‌సైట్ లింక్ ఆ మెసేజ్‌లోనే ఉంది." :
        "వెబ్‌సైట్ లింక్ కూడా ఆ మెసేజ్‌లోనే ఉంది.";
    const status="వాట్సాప్ రిక్వెస్ట్ తీసుకుంది. మీకు మెసేజ్ కనిపిస్తోందా?";
    const choices=/డ[ీి]ట|లింక్|details|link/u.test(words) ? [contents,sentTo,status] : [sentTo,status,contents];
    const line=[...choices,wording.whatsappAlreadyRequested].find(s=>!recent.some(t=>t.text===s));
    return {text:line ?? (recent.at(-1)?.text===status ? wording.whatsappAlreadyRequested : status)};
  }
  function nextVisit(offers:Offer[],kind:"visit"|"change"):ActionReply {
    const current=offers[0];
    return current ? ask({kind,offers,stepId:randomUUID(),expiry:Date.now()+maxOfferAge},wording.offer(timeFormat.format(new Date(current.startsAt)),kind==="change")) : {text:wording.visitUnavailable};
  }
  function handle(text:string,signal:AbortSignal,context:FollowupContext={}):ActionReply|Promise<ActionReply>|undefined {
    turn++;
    if (context.language && context.language!==language) {
      pending=undefined;
      if (!Object.hasOwn(copy,context.language)) return;
      language=context.language;
      wording=copy[language as SupportedLanguage];
      timeFormat=formatter(language as SupportedLanguage);
    }
    const words=followupWords(text);
    const previous=pending;
    pending=undefined;
    const recent=recentMessage;
    recentMessage=false;
    if (declineSite.test(words)) {
      skipSpokenSite=true;
      recentMessage=recent;
      return {text:wording.noConsent};
    }
    // A yes to reading a site aloud can never authorize a message.
    if (previous?.kind==="spokenSite" && previous.expiry>Date.now()) {
      if (website && (yes.test(words) || /^(?:చెప్పండి|చెప్పు|చెప్పండి అండి|go ahead|बताइए)$/u.test(words))) return {text:website};
      if (no.test(words)) return {text:wording.noConsent};
    }
    const preceding=previous?.kind==="spokenSite" ? undefined : previous;
    const whatsapp=whatsappIntent(words,preceding?.kind==="whatsapp",recent);
    recentMessage=!!whatsapp && whatsapp!=="decline";
    if (whatsapp==="decline") return {text:wording.noConsent};
    if (whatsapp==="messageOnly") skipSpokenSite=true;
    const sameNumber=sameNumberInstruction(words);
    if (sameNumber && whatsappStatus) return confirmExisting(words,context);
    if (preceding && (yes.test(words) || scopedConfirmation[preceding.kind].test(words) ||
      (preceding.kind==="whatsapp" && (whatsapp==="request" || sameNumber)))) {
      if (preceding.expiry<=Date.now()) return {text:preceding.kind==="whatsapp" ? wording.whatsappUnavailable : wording.visitUnconfirmed};
      signal.throwIfAborted();
      if (preceding.kind==="whatsapp") {
        if (whatsapp==="request") {
          const changed=requestedTopics(words,{});
          if (changed[0]!=="overview") preceding.topics=changed;
        }
        return submitWhatsApp(preceding,signal);
      }
      return request(preceding.kind==="change" ? "visit.change.confirm" : "visit.confirm",
        preceding.stepId,signal,preceding.offers[0].id).then(result=>{
        if ((result.status==="booked" || result.status==="rescheduled" || result.status==="already-booked") && result.startsAt) {
          return {text:wording.booked(timeFormat.format(new Date(result.startsAt)),result.status==="rescheduled")};
        }
        return {text:result.status==="conflict" ? wording.visitConflict : wording.visitUnconfirmed};
      });
    }
    if (preceding && no.test(words)) {
      if (preceding.kind==="whatsapp") return {text:wording.noConsent};
      return preceding.expiry>Date.now() ? nextVisit(preceding.offers.slice(1),preceding.kind) : {text:wording.visitUnavailable};
    }
    if (whatsapp) {
      if (!grant.whatsapp) {
        if (whatsapp==="messageOnly") return {text:wording.messageOnly};
        if (language==="Telugu" && !skipSpokenSite && previous?.kind==="spokenSite" && whatsapp==="capability" && /పంపండి|పెట్టండి/u.test(words)) {
          return {text:"మీకు మెసేజ్ కావాలని అర్థమైందండి. ఈ కాల్‌లో వాట్సాప్‌కి పంపలేను. ఇక్కడే వివరాలు చెప్పగలను."};
        }
        if (skipSpokenSite || previous?.kind==="spokenSite" ||
            (whatsapp==="capability" && /లేదా|కాదా|yes or no|or not/u.test(words))) return {text:wording.cannotSend};
        if (!website) return {text:wording.whatsappUnavailable};
        return ask({kind:"spokenSite",expiry:Date.now()+maxOfferAge},wording.whatsappUnavailable+" "+wording.offerSite);
      }
      if (whatsappStatus && /(?:ఈ|ఇదే|అదే) నె?ంబర్/u.test(words)) return confirmExisting(words,context);
      if (whatsappStatus) return whatsappReply(whatsappStatus,true,whatsapp==="capability");
      const topics=preceding?.kind==="whatsapp" && (whatsapp==="messageOnly" || whatsapp==="capability")
        ? preceding.topics : requestedTopics(words,context);
      const prompt=language==="Telugu" && preceding?.kind==="whatsapp" && whatsapp==="capability"
        ? "అవునండి. లింక్‌తో సహా ఈ నంబర్‌కే పంపనా?" : whatsapp==="messageOnly" ? wording.confirmWithLink :
        whatsapp==="capability" ? wording.canRequest+" "+wording.askWhatsApp : wording.askWhatsApp;
      return ask({kind:"whatsapp",stepId:randomUUID(),expiry:Date.now()+maxOfferAge,topics},prompt);
    }
    const action=changeVisit.test(words) ? "change" : bookVisit.test(words) ? "visit" : undefined;
    if (action==="visit" || action==="change") {
      if (!grant.visits) return {text:wording.visitUnavailable};
      return request(action==="change" ? "visit.change.options" : "visit.options",randomUUID(),signal)
        .then(result=>result.status==="options" ? nextVisit(result.slots ?? [],action) : {text:wording.visitUnavailable});
    }
    return undefined;
  }
  return Object.assign(handle,{pending:()=>!!pending && pending.expiry>Date.now(),clear:()=>{turn++; pending=undefined;recentMessage=false;}});
}
