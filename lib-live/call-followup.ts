import { randomUUID } from "node:crypto";
import type { Language } from "../lib/types";

export type CallFollowupGrant = {token:string; whatsapp:boolean; visits:boolean};
export type CallFollowupAction = "whatsapp.send" | "visit.options" | "visit.change.options" | "visit.confirm" | "visit.change.confirm";
export type CallFollowupRequest = {token:string; action:CallFollowupAction; slotId?:string; stepId:string};
type Offer = {id:string; startsAt:string};
type ActionStatus = "accepted" | "sending" | "booked" | "rescheduled" | "already-booked" |
  "conflict" | "unavailable" | "blocked" | "failed" | "unknown" | "options";
export type CallFollowupResponse = {status: ActionStatus; slots?: Offer[]; startsAt?:string};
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
  const {status,startsAt,slots}=value as Partial<CallFollowupResponse>;
  if (!status || !knownStatuses.has(status)) return {status:"unknown"};
  return {
    status,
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
  offer:(time:string,changing:boolean)=>string; booked:(time:string,changed:boolean)=>string;
  visitUnavailable:string; visitConflict:string; visitUnconfirmed:string; noConsent:string;
};
const supported = ["English","Telugu","Hindi"] as const;
type SupportedLanguage = typeof supported[number];
const copy:Record<SupportedLanguage,Copy>={
  English:{
    askWhatsApp:"May I send the business website link on WhatsApp to the number I just called?",
    whatsappAccepted:"WhatsApp has accepted the message. You can check your WhatsApp.",
    whatsappUnconfirmed:"I couldn’t confirm the WhatsApp request. The team can check it.",
    whatsappUnavailable:"The WhatsApp link isn’t available from this call.",
    offer:(time,changing)=>changing ? `May I move your site visit to ${time}, India time?` : `May I book your site visit for ${time}, India time?`,
    booked:(time,changed)=>changed ? `Your site visit has been moved to ${time}, India time.` : `Your site visit is booked for ${time}, India time.`,
    visitUnavailable:"I can’t offer a site-visit time on this call. The team can check availability.",
    visitConflict:"That time is no longer available. The team can check another time with you.",
    visitUnconfirmed:"I couldn’t confirm that change. The team can check your booking.",
    noConsent:"All right. What else can I help with?",
  },
  Telugu:{
    askWhatsApp:"నేను ఇప్పుడే కాల్ చేసిన ఈ నంబర్‌కి వాట్సాప్‌లో వెబ్‌సైట్ లింక్ పంపనా అండి?",
    whatsappAccepted:"లింక్ పంపే రిక్వెస్ట్ వాట్సాప్‌కి వెళ్లింది అండి. మీ మెసేజ్‌లు చూసుకోండి.",
    whatsappUnconfirmed:"వాట్సాప్ రిక్వెస్ట్ కన్ఫర్మ్ కాలేదండి. టీమ్ చూసి చెప్తుంది.",
    whatsappUnavailable:"ఈ కాల్ నుంచి వాట్సాప్ లింక్ పంపడం కుదరట్లేదు అండి.",
    offer:(time,changing)=>changing ? `మీ సైట్ విజిట్‌ని ${time}, ఇండియా టైమ్‌కి మార్చనా అండి?` : `ఇండియా టైమ్ ప్రకారం ${time} సైట్ విజిట్ బుక్ చేయనా అండి?`,
    booked:(time,changed)=>changed ? `మీ సైట్ విజిట్ ${time}, ఇండియా టైమ్‌కి మార్చాను అండి.` : `మీ సైట్ విజిట్ ${time}, ఇండియా టైమ్‌కి బుక్ అయింది అండి.`,
    visitUnavailable:"ఈ కాల్‌లో సైట్ విజిట్ టైమ్ చెప్పడం కుదరట్లేదు అండి. టీమ్ చెక్ చేయగలదు.",
    visitConflict:"ఆ టైమ్ ఇప్పుడు ఖాళీగా లేదండి. టీమ్‌తో ఇంకో టైమ్ చూసుకోవచ్చు.",
    visitUnconfirmed:"ఆ బుకింగ్ కన్ఫర్మ్ కాలేదండి. టీమ్ చెక్ చేయగలదు.",
    noConsent:"సరేనండి. ఇంకేమైనా చెప్పండి.",
  },
  Hindi:{
    askWhatsApp:"जिस नंबर पर अभी बात हो रही है, क्या उसी पर वेबसाइट का लिंक WhatsApp कर दूँ?",
    whatsappAccepted:"लिंक भेजने की रिक्वेस्ट WhatsApp तक पहुँच गई है। अपने मैसेज देख लीजिए।",
    whatsappUnconfirmed:"WhatsApp की रिक्वेस्ट कन्फर्म नहीं हुई। टीम इसे देख सकती है।",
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

function requestedAction(text:string) {
  // Only direct requests enter the action workflow. This deliberately ignores model output.
  if (/^(?:please )?(?:(?:can|could|would) you )?(?:whatsapp me|send (?:me )?(?:the |some )?(?:more )?(?:details|information|(?:website )?link) (?:on|over|by|via) whatsapp)(?: please)?$/u.test(text) ||
      /^(?:(?:నాకు )?వాట్సాప్(?:లో| లో)? (?:వెబ్సైట్ )?(?:లింక్|వివరాలు) (?:పంపండి|పంపగలరా)|(?:मुझे )?(?:व्हाट्सऐप|व्हाट्सएप|वॉट्सऐप|whatsapp) पर (?:वेबसाइट का )?(?:लिंक|डिटेल्स) भेज (?:दीजिए|दें|दो))(?: అండి| जी)?$/u.test(text)) return "whatsapp";
  if (changeVisit.test(text)) return "change";
  if (bookVisit.test(text)) return "visit";
}

const yes=/^(?:yes(?: please)?|confirm(?: it)?|हाँ(?: जी)?|हां(?: जी)?|अवश्य|అవును(?: అండి)?|సరే(?: అండి)?|సరేనండి)$/u;
const scopedConfirmation={
  whatsapp:/^(?:(?:yes )?send it|(?:हाँ )?भेज दीजिए|(?:అవును |సరే )?పంపండి)(?: please| जी| అండి)?$/u,
  visit:/^(?:(?:yes )?book it|(?:हाँ )?बुक कर दीजिए|(?:అవును |సరే )?(?:ఆ టైమ్ కి )?బుక్ చేయండి)(?: please| जी| అండి)?$/u,
  change:/^(?:(?:yes )?(?:change|reschedule) it|(?:हाँ )?बदल दीजिए|(?:అవును |సరే )?మార్చండి)(?: please| जी| అండి)?$/u,
};
const no=/^(?:no(?: thanks| thank you)?|another time|can you offer another time|नहीं(?: जी)?|कोई और(?: समय| टाइम)|వద్దు|వద్దండి|కాదు|ఇంకో టైమ్(?: చెప్పండి)?)$/u;
const maxOfferAge=60_000;
type Pending = {kind:"whatsapp";stepId:string;expiry:number} |
  {kind:"visit"|"change";stepId:string;expiry:number;offers:Offer[]};

export function createCallFollowupDialogue(language:Language,grant:CallFollowupGrant,run:RunCallFollowup) {
  if (!Object.hasOwn(copy,language)) return;
  const wording=copy[language as SupportedLanguage];
  const timeFormat=new Intl.DateTimeFormat(
    {English:"en-IN",Telugu:"te-IN",Hindi:"hi-IN"}[language as SupportedLanguage],
    {timeZone:"Asia/Kolkata",weekday:"long",month:"long",day:"numeric",year:"numeric",hour:"numeric",minute:"2-digit"},
  );
  let pending:Pending|undefined;
  let whatsappUsed=false;
  const request=(action:CallFollowupAction,stepId:string,signal:AbortSignal,slotId?:string)=>
    run({token:grant.token,action,stepId,...(slotId ? {slotId} : {})},signal);
  function ask(prompt:Pending,text:string):ActionReply {
    return {text,heard:()=>{pending=prompt;}};
  }
  function nextVisit(offers:Offer[],kind:"visit"|"change"):ActionReply {
    const current=offers[0];
    return current ? ask({kind,offers,stepId:randomUUID(),expiry:Date.now()+maxOfferAge},wording.offer(timeFormat.format(new Date(current.startsAt)),kind==="change")) : {text:wording.visitUnavailable};
  }
  return (text:string,signal:AbortSignal):ActionReply|Promise<ActionReply>|undefined=>{
    const words=followupWords(text);
    const preceding=pending;
    pending=undefined;
    const action=requestedAction(words);
    if (preceding && (yes.test(words) || scopedConfirmation[preceding.kind].test(words))) {
      if (preceding.expiry<=Date.now()) return {text:preceding.kind==="whatsapp" ? wording.whatsappUnavailable : wording.visitUnconfirmed};
      signal.throwIfAborted();
      if (preceding.kind==="whatsapp") {
        whatsappUsed=true;
        return request("whatsapp.send",preceding.stepId,signal).then(result=>({text:result.status==="accepted" ? wording.whatsappAccepted :
          result.status==="blocked" || result.status==="unavailable" ? wording.whatsappUnavailable : wording.whatsappUnconfirmed}));
      }
      return request(preceding.kind==="change" ? "visit.change.confirm" : "visit.confirm",
        preceding.stepId,signal,preceding.offers[0].id).then(result=>{
        if ((result.status==="booked" || result.status==="rescheduled" || result.status==="already-booked") && result.startsAt) {
          return {text:wording.booked(timeFormat.format(new Date(result.startsAt)),result.status==="rescheduled")};
        }
        return {text:result.status==="conflict" ? wording.visitConflict : wording.visitUnconfirmed};
      });
    }
    if (preceding && !action && no.test(words)) {
      if (preceding.kind==="whatsapp") return {text:wording.noConsent};
      return preceding.expiry>Date.now() ? nextVisit(preceding.offers.slice(1),preceding.kind) : {text:wording.visitUnavailable};
    }
    if (action==="whatsapp") {
      if (!grant.whatsapp || whatsappUsed) return {text:wording.whatsappUnavailable};
      return ask({kind:"whatsapp",stepId:randomUUID(),expiry:Date.now()+maxOfferAge},wording.askWhatsApp);
    }
    if (action==="visit" || action==="change") {
      if (!grant.visits) return {text:wording.visitUnavailable};
      return request(action==="change" ? "visit.change.options" : "visit.options",randomUUID(),signal)
        .then(result=>result.status==="options" ? nextVisit(result.slots ?? [],action) : {text:wording.visitUnavailable});
    }
    return undefined;
  };
}
