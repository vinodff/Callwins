"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Bell, Check, Clock3, MessageCircle, Phone, Plus } from "lucide-react";
import { canonicalPhone } from "../../lib/phone";
import { shopFactLimits } from "../../lib/shop-facts";
import { buildShopPractice } from "../../lib/shop-practice";
import { missedCallerName, missedCallNoMessage, shopScenarios, type ShopFacts, type ShopProfile, type ShopRequest, type ShopScenario } from "../../lib/types";
import { ShopCallSetup } from "./ShopCallSetup";
import { ShopWebsiteImport } from "./ShopWebsiteImport";
import { api } from "./http";
import { Button, Empty, Heading, Modal, type PanelProps } from "./ui";
import styles from "./Shop.module.css";

const names = { English:"English", Hindi:"हिन्दी", Telugu:"తెలుగు" } as const;
const locales = { English:"en-IN", Hindi:"hi-IN", Telugu:"te-IN" } as const;
const kinds = ["retail","salon","repair","other"] as const;
const displayLanguages = ["English","Hindi","Telugu"] as const;
type ShopLanguage = ShopProfile["language"];
type RequestView = "open" | "missed" | "done" | "practice";
type ContactChannel="call"|"whatsapp";
type PreparedContact={phone:string;shopName:string};

const english = {
  title:"My shop", detail:"Set up your shop, try a sample call and see which customers need a reply.", pageLanguage:"Shop page language",
  details:"Shop details", setupHelp:"Start with your shop name and the details customers often ask about.", name:"Shop name", kind:"Business type",
  retail:"Retail shop", salon:"Salon", repair:"Repair shop", other:"Other business", callLanguage:"Shop call language", hours:"Opening hours",
  callLanguageHelp:"Use this language for practice. Forwarded calls use English until Hindi is verified for your line.",
  address:"Shop address", services:"Services", prices:"Price information", optional:"Optional", edit:"Edit shop details", save:"Save shop details",
  detailsSaved:"Shop details saved.", cancel:"Cancel", practiceTitle:"Practice a call", scenario:"Practice scenario", showPractice:"Show practice call",
  savePractice:"Save practice request", practiceSaved:"Sample request added under Practice.", practiceHelp:"Use a fictional caller to see what your receptionist would say.",
  hoursCase:"Ask about opening hours", servicesCase:"Ask what the shop offers", unknownCase:"Ask for an unlisted price", priceCase:"Say the price is too high", bookingCase:"Request an appointment", humanCase:"Ask to speak to a person",
  receptionist:"Receptionist", customer:"Customer", transcript:"Sample conversation", nextStep:"What happens next",
  queue:"Customer requests", requestModes:"Customer request views", add:"Add request", open:"Needs a reply", done:"Completed", practice:"Practice",
  queueHelp:"Review messages left with your agent or add a request from a customer yourself.",
  missed:"Missed calls",missedLabel:"Missed call",emptyMissed:"No open missed calls",emptyMissedHelp:"Messages left with your agent will appear here.",
  newAlerts:(n:number)=> n===1 ? "1 new missed call" : `${n} new missed calls`,review:"Review missed calls",markRead:"Mark as seen",seen:"Alert marked as seen.",
  received:"Received",unknownCaller:"Unknown caller",noMessage:"The caller didn’t leave a message.",callRequested:"The caller asked for a callback.",noNumber:"No callback number was available.",noPermission:"The caller didn’t confirm a callback.",
  emptyOpen:"No requests need a reply", emptyOpenHelp:"Add a customer request when someone needs a callback or a reply.",
  emptyDone:"No completed requests", emptyDoneHelp:"Requests you finish will appear here.",
  emptyPractice:"No saved practice requests", emptyPracticeHelp:"Try a practice call that asks for a callback, a person or an appointment.",
  customerName:"Customer name", phone:"Phone number", request:"What do they need?", due:"Callback date and time (India time)",
  callPermission:"They agreed to a callback", messagePermission:"They agreed to a WhatsApp message", saveRequest:"Save request", requestSaved:"Customer request saved.",
  call:"Call customer", whatsapp:"Open WhatsApp draft", whatsappHint:"Review and send the draft in WhatsApp.", markDone:"Mark done", reopen:"Reopen", stop:"Stop contacting",
  contactUnavailable:"Contact permission could not be confirmed. Refresh the request before trying again.", checkingContact:"Checking contact permission…",
  stopTitle:"Stop contacting this number?", stopHelp:"This marks the number as opted out and turns off contact shortcuts for it.", stopped:"Contact preference saved.",
  updated:"Request updated.", optedOut:"Do not contact", overdue:"Overdue", today:"Due today", later:"Scheduled", untimed:"Needs a reply", changeTime:"Plan callback time",
  saveTime:"Save callback time", invalidTime:"Enter a valid date and time in India time.", indiaTime:"India time",
  followUpMessage:(shop:string)=>`Hello, this is ${shop}. I’m following up on your request. Please reply when convenient.`,
};

const copy:Record<ShopLanguage,typeof english> = {
  English:english,
  Hindi:{
    title:"मेरी दुकान", detail:"दुकान की जानकारी जोड़ें, एक नमूना कॉल आज़माएँ और देखें कि किन ग्राहकों को जवाब चाहिए।", pageLanguage:"इस पेज की भाषा",
    details:"दुकान की जानकारी", setupHelp:"दुकान का नाम और वे बातें लिखें जो ग्राहक अक्सर पूछते हैं।", name:"दुकान का नाम", kind:"कारोबार का प्रकार",
    retail:"खुदरा दुकान", salon:"सैलून", repair:"मरम्मत की दुकान", other:"अन्य कारोबार", callLanguage:"दुकान की कॉल की भाषा", hours:"खुलने का समय",
    callLanguageHelp:"इस भाषा में प्रैक्टिस करें। फ़ॉरवर्ड की गई कॉल अभी अंग्रेज़ी में आएँगी। लाइन पर हिंदी की जाँच के बाद उसे चालू किया जा सकता है।",
    address:"दुकान का पता", services:"सेवाएँ", prices:"कीमत की जानकारी", optional:"वैकल्पिक", edit:"जानकारी बदलें", save:"जानकारी सहेजें",
    detailsSaved:"दुकान की जानकारी सहेजी गई।", cancel:"रद्द करें", practiceTitle:"कॉल का अभ्यास", scenario:"अभ्यास के लिए सवाल", showPractice:"नमूना कॉल देखें",
    savePractice:"नमूना अनुरोध सहेजें", practiceSaved:"नमूना अनुरोध अभ्यास सूची में जुड़ गया।", practiceHelp:"एक काल्पनिक ग्राहक की कॉल में देखें कि रिसेप्शनिस्ट क्या कहेगा।",
    hoursCase:"दुकान कब खुलती है?", servicesCase:"दुकान में क्या मिलता है?", unknownCase:"ऐसी कीमत पूछें जो दर्ज नहीं है", priceCase:"कहें कि रेट ज़्यादा है", bookingCase:"मिलने का समय माँगें", humanCase:"किसी व्यक्ति से बात करने को कहें",
    receptionist:"रिसेप्शनिस्ट", customer:"ग्राहक", transcript:"नमूना बातचीत", nextStep:"आगे क्या होगा",
    queue:"ग्राहकों के अनुरोध", requestModes:"अनुरोध की सूची चुनें", add:"अनुरोध जोड़ें", open:"जवाब देना है", done:"पूरे हुए", practice:"अभ्यास",
    queueHelp:"एजेंट के लिए छोड़े गए संदेश देखें या ग्राहक का अनुरोध ख़ुद जोड़ें।",
    missed:"छूटी कॉल",missedLabel:"छूटी हुई कॉल",emptyMissed:"कोई छूटी कॉल बाकी नहीं है",emptyMissedHelp:"ग्राहक एजेंट के लिए जो संदेश छोड़ेंगे, वे यहाँ दिखेंगे।",
    newAlerts:n=>`${n} नई छूटी कॉल`,review:"छूटी कॉल देखें",markRead:"देखा हुआ चिह्नित करें",seen:"सूचना देखी हुई चिह्नित हुई।",
    received:"कॉल का समय",unknownCaller:"अज्ञात कॉलर",noMessage:"कॉलर ने कोई संदेश नहीं छोड़ा।",callRequested:"कॉलर ने वापस फ़ोन करने को कहा है।",noNumber:"वापस फ़ोन करने के लिए कोई नंबर नहीं मिला।",noPermission:"कॉलर ने वापस फ़ोन की पुष्टि नहीं की।",
    emptyOpen:"अभी किसी अनुरोध का जवाब बाकी नहीं है", emptyOpenHelp:"जब किसी ग्राहक को फ़ोन या जवाब चाहिए, उसका अनुरोध यहाँ जोड़ें।",
    emptyDone:"अभी कोई अनुरोध पूरा नहीं हुआ", emptyDoneHelp:"पूरे किए गए अनुरोध यहाँ दिखेंगे।",
    emptyPractice:"अभी कोई नमूना अनुरोध सहेजा नहीं गया", emptyPracticeHelp:"फ़ोन वापस करने, किसी से बात करने या मिलने का समय माँगने वाला अभ्यास देखें।",
    customerName:"ग्राहक का नाम", phone:"फ़ोन नंबर", request:"उन्हें क्या चाहिए?", due:"वापस फ़ोन करने की तारीख और समय (भारत का समय)",
    callPermission:"वे वापस फ़ोन करने के लिए सहमत हैं", messagePermission:"वे WhatsApp संदेश के लिए सहमत हैं", saveRequest:"अनुरोध सहेजें", requestSaved:"अनुरोध सहेजा गया।",
    call:"ग्राहक को फ़ोन करें", whatsapp:"WhatsApp का मसौदा खोलें", whatsappHint:"WhatsApp में मसौदा देखें और भेजें।", markDone:"पूरा करें", reopen:"फिर खोलें", stop:"संपर्क बंद करें",
    contactUnavailable:"संपर्क की अनुमति की पुष्टि नहीं हुई। फिर कोशिश करने से पहले अनुरोध को रीफ़्रेश करें।", checkingContact:"संपर्क की अनुमति जाँच रहे हैं…",
    stopTitle:"इस नंबर से संपर्क बंद करें?", stopHelp:"नंबर पर संपर्क बंद की पसंद दर्ज होगी और संपर्क बटन हट जाएंगे।", stopped:"संपर्क की पसंद सहेजी गई।",
    updated:"अनुरोध अपडेट हो गया।", optedOut:"संपर्क न करें", overdue:"समय बीत गया", today:"आज करना है", later:"समय तय है", untimed:"जवाब देना है", changeTime:"वापस फ़ोन करने का समय तय करें",
    saveTime:"समय सहेजें", invalidTime:"भारत के समय के अनुसार सही तारीख और समय लिखें।", indiaTime:"भारत का समय",
    followUpMessage:shop=>`नमस्ते, हम ${shop} से हैं। हम आपके अनुरोध के बारे में संपर्क कर रहे हैं। जब सुविधाजनक हो, जवाब दें।`,
  },
  Telugu:{
    title:"నా దుకాణం", detail:"దుకాణం వివరాలు నమోదు చేసి, నమూనా కాల్ ప్రయత్నించి, ఎవరికి తిరిగి సమాధానం ఇవ్వాలో చూడండి.", pageLanguage:"ఈ పేజీ భాష",
    details:"దుకాణం వివరాలు", setupHelp:"దుకాణం పేరు, వినియోగదారులు తరచుగా అడిగే వివరాలు రాయండి.", name:"దుకాణం పేరు", kind:"వ్యాపారం రకం",
    retail:"చిల్లర దుకాణం", salon:"సెలూన్", repair:"మరమ్మతు దుకాణం", other:"ఇతర వ్యాపారం", callLanguage:"షాప్ కాల్ భాష", hours:"తెరిచే సమయం",
    callLanguageHelp:"ఈ భాషలో ప్రాక్టీస్ చేయొచ్చు. మీ లైన్‌లో హిందీని టెస్ట్ చేసి ఆన్ చేసే వరకు ఫార్వర్డ్ అయిన కాల్స్ ఇంగ్లీష్‌లో ఉంటాయి.",
    address:"దుకాణం చిరునామా", services:"సేవలు", prices:"ధరల వివరాలు", optional:"ఐచ్ఛికం", edit:"వివరాలు మార్చండి", save:"వివరాలు సేవ్ చేయండి",
    detailsSaved:"దుకాణం వివరాలు సేవ్ అయ్యాయి.", cancel:"రద్దు", practiceTitle:"కాల్ అభ్యాసం", scenario:"అభ్యాస ప్రశ్న", showPractice:"నమూనా కాల్ చూడండి",
    savePractice:"నమూనా అభ్యర్థనను సేవ్ చేయండి", practiceSaved:"నమూనా అభ్యర్థన అభ్యాస జాబితాలో చేరింది.", practiceHelp:"ఊహాత్మక వినియోగదారుడి కాల్‌కు రిసెప్షనిస్ట్ ఏం చెబుతారో చూడండి.",
    hoursCase:"దుకాణం ఎప్పుడు తెరుస్తారు?", servicesCase:"దుకాణంలో ఏమేమి అందుబాటులో ఉన్నాయి?", unknownCase:"నమోదు చేయని ధర అడగండి", priceCase:"రేటు ఎక్కువగా ఉందని చెప్పండి", bookingCase:"అపాయింట్‌మెంట్ అడగండి", humanCase:"ఒక వ్యక్తితో మాట్లాడాలని అడగండి",
    receptionist:"రిసెప్షనిస్ట్", customer:"వినియోగదారు", transcript:"నమూనా సంభాషణ", nextStep:"తదుపరి చర్య",
    queue:"వినియోగదారుల అభ్యర్థనలు", requestModes:"అభ్యర్థనల జాబితాను ఎంచుకోండి", add:"అభ్యర్థన జోడించండి", open:"సమాధానం ఇవ్వాలి", done:"పూర్తయినవి", practice:"అభ్యాసం",
    queueHelp:"ఏజెంట్‌కు ఇచ్చిన సందేశాలను చూడండి లేదా కస్టమర్ అభ్యర్థనను మీరే జోడించండి.",
    missed:"మిస్సయిన కాల్స్",missedLabel:"మిస్సయిన కాల్",emptyMissed:"పెండింగ్‌లో మిస్సయిన కాల్స్ లేవు",emptyMissedHelp:"కస్టమర్లు ఏజెంట్‌కు చెప్పిన సందేశాలు ఇక్కడ కనిపిస్తాయి.",
    newAlerts:n=>`${n} కొత్త మిస్సయిన కాల్స్`,review:"మిస్సయిన కాల్స్ చూడండి",markRead:"చూసినట్లు గుర్తించండి",seen:"సూచనను చూసినట్లు గుర్తించాం.",
    received:"కాల్ వచ్చిన సమయం",unknownCaller:"తెలియని కాలర్",noMessage:"కాలర్ ఎటువంటి సందేశం ఇవ్వలేదు.",callRequested:"కస్టమర్ తిరిగి కాల్ చేయమని అడిగారు.",noNumber:"తిరిగి కాల్ చేయడానికి నంబర్ అందుబాటులో లేదు.",noPermission:"తిరిగి కాల్ చేయడానికి కాలర్ అనుమతి ఇవ్వలేదు.",
    emptyOpen:"సమాధానం ఇవ్వాల్సిన అభ్యర్థనలు లేవు", emptyOpenHelp:"వినియోగదారుకు తిరిగి కాల్ లేదా సమాధానం అవసరమైతే అభ్యర్థనను జోడించండి.",
    emptyDone:"ఇంకా పూర్తి చేసిన అభ్యర్థనలు లేవు", emptyDoneHelp:"మీరు పూర్తి చేసిన అభ్యర్థనలు ఇక్కడ కనిపిస్తాయి.",
    emptyPractice:"ఇంకా నమూనా అభ్యర్థనలు లేవు", emptyPracticeHelp:"తిరిగి కాల్, ఒక వ్యక్తితో మాట్లాడటం లేదా అపాయింట్‌మెంట్ అడిగే నమూనా కాల్ ప్రయత్నించండి.",
    customerName:"వినియోగదారుడి పేరు", phone:"ఫోన్ నంబర్", request:"వారికి ఏం కావాలి?", due:"తిరిగి కాల్ చేయాల్సిన తేదీ, సమయం (భారత సమయం)",
    callPermission:"వారు తిరిగి కాల్‌కు అంగీకరించారు", messagePermission:"వారు WhatsApp సందేశానికి అంగీకరించారు", saveRequest:"అభ్యర్థనను సేవ్ చేయండి", requestSaved:"అభ్యర్థన సేవ్ అయింది.",
    call:"వినియోగదారుకు కాల్ చేయండి", whatsapp:"WhatsApp ముసాయిదా తెరవండి", whatsappHint:"WhatsAppలో ముసాయిదాను చూసి పంపండి.", markDone:"పూర్తయిందని గుర్తించండి", reopen:"మళ్లీ తెరవండి", stop:"సంప్రదించడం ఆపండి",
    contactUnavailable:"సంప్రదింపు అనుమతిని నిర్ధారించలేకపోయాము. మళ్లీ ప్రయత్నించే ముందు అభ్యర్థనను రిఫ్రెష్ చేయండి.", checkingContact:"సంప్రదింపు అనుమతిని తనిఖీ చేస్తున్నాము…",
    stopTitle:"ఈ నంబర్‌ను సంప్రదించడం ఆపాలా?", stopHelp:"ఈ నంబర్‌కు సంప్రదింపులు వద్దని నమోదు చేసి, అందుకు సంబంధించిన బటన్లను తీసివేస్తాము.", stopped:"సంప్రదింపు ప్రాధాన్యత సేవ్ అయింది.",
    updated:"అభ్యర్థన నవీకరించబడింది.", optedOut:"సంప్రదించవద్దు", overdue:"సమయం దాటింది", today:"ఈరోజు చేయాలి", later:"సమయం నిర్ణయించారు", untimed:"సమాధానం ఇవ్వాలి", changeTime:"తిరిగి కాల్ సమయం నిర్ణయించండి",
    saveTime:"సమయం సేవ్ చేయండి", invalidTime:"భారత సమయం ప్రకారం సరైన తేదీ, సమయం నమోదు చేయండి.", indiaTime:"భారత సమయం",
    followUpMessage:shop=>`నమస్కారం, మేము ${shop} నుంచి మాట్లాడుతున్నాం. మీ అభ్యర్థన గురించి సంప్రదిస్తున్నాం. వీలున్నప్పుడు దయచేసి స్పందించండి.`,
  },
};

const languageKey = "callswins.shop.language";
const indiaDay = new Intl.DateTimeFormat("en-IN",{day:"numeric",month:"numeric",year:"numeric",timeZone:"Asia/Kolkata"});

function requestPriority(dueAt:string|undefined,now:number) {
  const timestamp=Date.parse(dueAt ?? "");
  if (!Number.isFinite(timestamp)) return 2;
  if (timestamp<=now) return 0;
  if (indiaDay.format(timestamp)===indiaDay.format(now)) return 1;
  return 3;
}

function sortOpenRequests(a:ShopRequest,b:ShopRequest,now:number) {
  return requestPriority(a.dueAt,now)-requestPriority(b.dueAt,now) ||
    (a.dueAt ?? a.createdAt).localeCompare(b.dueAt ?? b.createdAt);
}

function unreadAlert(item:ShopRequest) {
  return !!item.ownerAlertAt && !item.alertReadAt;
}

function allowedContact(item:ShopRequest,channel:ContactChannel,blocked:boolean) {
  if (item.source==="practice" || item.status!=="open" || blocked || !item.phone || !canonicalPhone(item.phone)) return false;
  return channel==="call" ? item.permissionToCall : item.source==="manual" && item.permissionToMessage;
}

function indiaTimeToISO(value:string) {
  const timestamp=Date.parse(`${value}+05:30`);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : undefined;
}

function toIndiaInput(value?:string) {
  const timestamp=Date.parse(value ?? "");
  return Number.isFinite(timestamp) ? new Date(timestamp+5.5*60*60*1000).toISOString().slice(0,16) : "";
}

function readableTime(value:string,language:ShopLanguage) {
  const timestamp=Date.parse(value);
  if (!Number.isFinite(timestamp)) return "";
  return new Intl.DateTimeFormat(locales[language],{day:"numeric",month:"short",hour:"numeric",minute:"2-digit",timeZone:"Asia/Kolkata"}).format(timestamp);
}

function factFields(shop?:ShopProfile):ShopFacts {
  return {name:shop?.name ?? "",hours:shop?.hours ?? "",address:shop?.address ?? "",services:shop?.services ?? "",priceNotes:shop?.priceNotes ?? ""};
}

export function Shop({ data, mutate, busy, canManageRecipients }: PanelProps & {canManageRecipients:boolean}) {
  const [language,setLanguage]=useState<ShopLanguage>("English");
  const [editing,setEditing]=useState(false);
  const [factDraft,setFactDraft]=useState(()=>factFields(data.shop));
  const [baseline,setBaseline]=useState<ShopProfile|null>(null);
  const [scenario,setScenario]=useState<ShopScenario>("hours");
  const [preview,setPreview]=useState<ShopScenario>();
  const [savedPractice,setSavedPractice]=useState(false);
  const [view,setView]=useState<RequestView>("open");
  const [visible,setVisible]=useState(20);
  const [adding,setAdding]=useState(false);
  const [stopping,setStopping]=useState<ShopRequest>();
  const [scheduling,setScheduling]=useState<ShopRequest>();
  const [now,setNow]=useState(Date.now);
  const [dateError,setDateError]=useState(false);
  const [contact,setContact]=useState<(PreparedContact & {id:string;channel:ContactChannel})>();
  const [checkingContact,setCheckingContact]=useState(false);
  const [contactError,setContactError]=useState(false);
  const contactCheck=useRef(false);
  const practiceTitle=useRef<HTMLHeadingElement>(null);
  const extraFacts=useRef<HTMLDetailsElement>(null);
  const shopForm=useRef<HTMLFormElement>(null);
  const requestTitle=useRef<HTMLHeadingElement>(null);
  const focusPracticeAfterSave=useRef(false);
  const focusRequestsAfterStop=useRef(false);

  useEffect(()=>{
    try {
      const saved=window.localStorage.getItem(languageKey);
      if (saved==="Hindi" || saved==="Telugu") setLanguage(saved);
    } catch { /* The language can still be changed for this visit. */ }
    const clock=window.setInterval(()=>setNow(Date.now()),60_000);
    const clearContact=()=>{if (document.hidden) setContact(undefined);};
    document.addEventListener("visibilitychange",clearContact);
    return ()=>{window.clearInterval(clock);document.removeEventListener("visibilitychange",clearContact);};
  },[]);
  useEffect(()=>{
    if (!editing && data.shop && focusPracticeAfterSave.current) {
      practiceTitle.current?.focus();
      focusPracticeAfterSave.current=false;
    }
  },[editing,data.shop]);
  useEffect(()=>{
    if (!stopping && focusRequestsAfterStop.current) {
      requestTitle.current?.focus();
      focusRequestsAfterStop.current=false;
    }
  },[stopping]);
  const hasShop=!!data.shop;
  useEffect(()=>{
    if (!hasShop) return;
    const openLinkedInbox=()=>{
      if (window.location.hash!=="#missed-calls" && new URLSearchParams(window.location.search).get("view")!=="missed-calls") return;
      setView("missed");
      setVisible(20);
      requestTitle.current?.focus();
    };
    openLinkedInbox();
    window.addEventListener("hashchange",openLinkedInbox);
    return ()=>window.removeEventListener("hashchange",openLinkedInbox);
  },[hasShop]);

  const t=copy[language];
  const shop=data.shop;
  const requests=data.shopRequests ?? [];
  const knownContacts=new Set(data.contacts.map(contact=>contact.phone));
  const doNotContact=new Set([
    ...data.contacts.filter(contact=>contact.dnd).map(contact=>contact.phone),
    ...requests.flatMap(item=>item.status==="opted-out" && item.source!=="practice" && item.phone && !knownContacts.has(item.phone) ? [item.phone] : []),
    ...(data.propertyFollowUps ?? []).flatMap(item=>item.details?.optOut && item.source!=="practice" && !knownContacts.has(item.phone) ? [item.phone] : []),
  ]);
  const currentContact=contact && requests.find(item=>item.id===contact.id);
  const contactAllowed=!!(shop && currentContact && contact && currentContact.phone && canonicalPhone(currentContact.phone)===contact.phone &&
    allowedContact(currentContact,contact.channel,doNotContact.has(contact.phone)));
  useEffect(()=>{
    if (contact && !contactAllowed) {
      setContact(undefined);
      setContactError(true);
      requestTitle.current?.focus({preventScroll:true});
    }
  },[contact,contactAllowed]);
  const openRequests=requests.filter(item=>item.source!=="practice" && item.status==="open");
  const missedCalls=openRequests.filter(item=>item.source==="missed-call");
  const newAlerts=missedCalls.filter(unreadAlert).length;
  const shown=(view==="open" ? openRequests.sort((a,b)=>sortOpenRequests(a,b,now)) : view==="missed" ?
    missedCalls.sort((a,b)=>Number(unreadAlert(b))-Number(unreadAlert(a)) || (b.ownerAlertAt ?? b.createdAt).localeCompare(a.ownerAlertAt ?? a.createdAt)) : requests.filter(item=>
    view==="practice" ? item.source==="practice" : item.source!=="practice" && item.status!=="open").sort((a,b)=>
    (b.completedAt ?? b.createdAt).localeCompare(a.completedAt ?? a.createdAt)));
  const practice=shop && preview ? buildShopPractice(shop,preview) : undefined;
  const scenarioLabels={hours:t.hoursCase,services:t.servicesCase,unknown:t.unknownCase,price:t.priceCase,booking:t.bookingCase,human:t.humanCase};

  function selectLanguage(next:ShopLanguage) {
    setLanguage(next);
    try { window.localStorage.setItem(languageKey,next); } catch { /* The choice still applies to this view. */ }
  }

  function selectView(next:RequestView) {
    setView(next);
    setVisible(20);
  }

  function draftFact(field:keyof ShopFacts,value:string) {
    setFactDraft(current=>({...current,[field]:value}));
  }

  function applyWebsiteFacts(facts:Partial<ShopFacts>) {
    setFactDraft(current=>({...current,...facts}));
    if (extraFacts.current && (facts.address || facts.services || facts.priceNotes)) extraFacts.current.open=true;
    const first=shopForm.current?.elements.namedItem(Object.keys(facts)[0] ?? "");
    if (first instanceof HTMLElement) first.focus();
  }

  async function saveShop(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values=new FormData(event.currentTarget);
    const details:ShopProfile={
      name:String(values.get("name")),kind:values.get("kind") as ShopProfile["kind"],language:values.get("language") as ShopLanguage,
      hours:String(values.get("hours")),address:String(values.get("address")),services:String(values.get("services")),priceNotes:String(values.get("priceNotes")),
    };
    focusPracticeAfterSave.current=true;
    if (await mutate({type:"shop.save",shop:details,baseline},t.detailsSaved)) {
      setEditing(false);
      setPreview(undefined);
    } else {
      focusPracticeAfterSave.current=false;
    }
  }

  async function savePractice() {
    if (!preview || !practice?.request) return;
    if (await mutate({type:"shop.practice",scenario:preview},t.practiceSaved)) {
      setSavedPractice(true);
      selectView("practice");
    }
  }

  async function saveRequest(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values=new FormData(event.currentTarget);
    const enteredTime=String(values.get("dueAt"));
    const dueAt=enteredTime ? indiaTimeToISO(enteredTime) : undefined;
    if (enteredTime && !dueAt) { setDateError(true); return; }
    if (await mutate({type:"shop.request.add",name:String(values.get("name")),phone:String(values.get("phone")),request:String(values.get("request")),dueAt,
      permissionToCall:values.has("permissionToCall"),permissionToMessage:values.has("permissionToMessage")},t.requestSaved)) {
      setAdding(false);
      selectView("open");
    }
  }

  async function schedule(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!scheduling) return;
    const dueAt=indiaTimeToISO(String(new FormData(event.currentTarget).get("dueAt")));
    if (!dueAt) { setDateError(true); return; }
    if (await mutate({type:"shop.request.update",id:scheduling.id,status:"open",dueAt},t.updated)) setScheduling(undefined);
  }

  async function changeRequestStatus(item:ShopRequest,status:"open"|"done") {
    if (await mutate({type:"shop.request.update",id:item.id,status,version:item.inboundVersion},t.updated)) {
      requestTitle.current?.focus({preventScroll:true});
    }
  }

  async function prepareContact(id:string,channel:ContactChannel) {
    if (contactCheck.current) return;
    contactCheck.current=true;
    setCheckingContact(true);setContactError(false);
    try {
      const params=new URLSearchParams({shopContact:id,channel});
      const prepared=await api<PreparedContact>(`/api/workspace?${params}`);
      if (!document.hidden) setContact({...prepared,id,channel});
    } catch {
      setContactError(true);
    } finally {
      contactCheck.current=false;
      setCheckingContact(false);
    }
  }

  return <div className={styles.shop} lang={locales[language].split("-")[0]}>
    <Heading title={t.title} detail={t.detail}>
      <label className={styles.language}>{t.pageLanguage}
        <select value={language} onChange={event=>selectLanguage(event.target.value as ShopLanguage)}>
          {displayLanguages.map(item=><option key={item} value={item} lang={locales[item].split("-")[0]}>{names[item]}</option>)}
        </select>
      </label>
    </Heading>

    {newAlerts>0 && <div className={styles.alertBanner}><Bell size={20} aria-hidden="true"/><strong role="status">{t.newAlerts(newAlerts)}</strong>
      <button type="button" className="bd-textlink" onClick={()=>{selectView("missed");requestTitle.current?.focus();}}>{t.review}</button></div>}
    <section className={`bd-box ${styles.panel}`} aria-labelledby="shop-profile-title">
      <div className={styles.sectionHead}>
        <div><h2 id="shop-profile-title">{shop && !editing ? shop.name : t.details}</h2>
          {(!shop || editing) && <p className="bd-form-note">{t.setupHelp}</p>}</div>
        {shop && !editing && <Button secondary onClick={()=>{setFactDraft(factFields(shop));setBaseline(shop);setEditing(true);}}>{t.edit}</Button>}
      </div>
      {!shop || editing ? <>
      <ShopWebsiteImport language={language} fields={factDraft} disabled={busy}
        labels={{name:t.name,hours:t.hours,address:t.address,services:t.services,priceNotes:t.prices}}
        onApply={applyWebsiteFacts}/>
      <form ref={shopForm} className="bd-form" onSubmit={saveShop}>
        <div className={styles.fields}>
          <label>{t.name}<input name="name" required maxLength={shopFactLimits.name} value={factDraft.name} onChange={event=>draftFact("name",event.target.value)} autoComplete="organization" /></label>
          <label>{t.kind}<select name="kind" defaultValue={shop?.kind ?? "retail"}>{kinds.map(kind=><option key={kind} value={kind}>{t[kind]}</option>)}</select></label>
          <label>{t.callLanguage}<select name="language" aria-describedby="shop-call-language-help" defaultValue={shop?.language ?? language}>
            {displayLanguages.map(item=><option key={item} value={item} lang={locales[item].split("-")[0]}>{names[item]}</option>)}
          </select><span id="shop-call-language-help" className="bd-form-note">{t.callLanguageHelp}</span></label>
          <label>{t.hours}<input name="hours" maxLength={shopFactLimits.hours} value={factDraft.hours} onChange={event=>draftFact("hours",event.target.value)} placeholder="Mon–Sat, 10 am–7 pm" /></label>
        </div>
        <details ref={extraFacts} className={styles.extraFacts} open={!!shop && editing}>
          <summary>{t.address}, {t.services.toLocaleLowerCase()}, {t.prices.toLocaleLowerCase()} <span className="bd-form-note">({t.optional.toLocaleLowerCase()})</span></summary>
          <div className={styles.fields}>
            <label>{t.address}<input name="address" maxLength={shopFactLimits.address} value={factDraft.address} onChange={event=>draftFact("address",event.target.value)} autoComplete="street-address" /></label>
            <label>{t.services}<textarea name="services" rows={2} maxLength={shopFactLimits.services} value={factDraft.services} onChange={event=>draftFact("services",event.target.value)} /></label>
            <label>{t.prices}<textarea name="priceNotes" rows={2} maxLength={shopFactLimits.priceNotes} value={factDraft.priceNotes} onChange={event=>draftFact("priceNotes",event.target.value)} /></label>
          </div>
        </details>
        <div className={styles.actions}>
          <Button type="submit" busy={busy}>{t.save}</Button>
          {shop && <Button secondary disabled={busy} onClick={()=>setEditing(false)}>{t.cancel}</Button>}
        </div>
      </form></> : <dl className={styles.facts}>
        <div><dt>{t.kind}</dt><dd>{t[shop.kind]}</dd></div>
        <div><dt>{t.callLanguage}</dt><dd>{names[shop.language]}</dd></div>
        {shop.hours && <div><dt>{t.hours}</dt><dd>{shop.hours}</dd></div>}
        {shop.address && <div><dt>{t.address}</dt><dd>{shop.address}</dd></div>}
        {shop.services && <div><dt>{t.services}</dt><dd>{shop.services}</dd></div>}
        {shop.priceNotes && <div><dt>{t.prices}</dt><dd>{shop.priceNotes}</dd></div>}
      </dl>}
    </section>

    {shop && <>
      <ShopCallSetup key={data.profile.id} canManageRecipients={canManageRecipients} language={language} callLanguage={shop.language} requests={requests} />
      <section className={`bd-box ${styles.panel}`} aria-labelledby="shop-practice-title">
        <div><h2 id="shop-practice-title" ref={practiceTitle} tabIndex={-1}>{t.practiceTitle}</h2><p className="bd-form-note">{t.practiceHelp}</p></div>
        <form className={`bd-form ${styles.practiceForm}`} onSubmit={event=>{event.preventDefault();setPreview(scenario);setSavedPractice(false);}}>
          <label>{t.scenario}<select value={scenario} disabled={busy} onChange={event=>setScenario(event.target.value as ShopScenario)}>
            {shopScenarios.map(item=><option key={item} value={item}>{scenarioLabels[item]}</option>)}
          </select></label>
          <Button type="submit" secondary disabled={busy}>{t.showPractice}</Button>
        </form>
        <p className="bd-sr" role="status">{practice && preview ? `${t.transcript}. ${scenarioLabels[preview]}` : ""}</p>
        {practice && preview && <article className={styles.sample} aria-label={t.transcript}>
          <h3>{scenarioLabels[preview]}</h3>
          <ol className={styles.transcript} role="list">
            {practice.transcript.map((turn,index)=><li key={index}>
              <b>{turn.speaker==="Customer" ? t.customer : t.receptionist}</b>
              <p lang={locales[shop.language].split("-")[0]}>{turn.text}</p>
            </li>)}
          </ol>
          <p><b>{t.nextStep}</b> <span lang={locales[shop.language].split("-")[0]}>{practice.nextStep}</span></p>
          {practice.request && <div className={styles.actions}><Button disabled={savedPractice} busy={busy} onClick={()=>void savePractice()}>{t.savePractice}</Button></div>}
        </article>}
      </section>

      <section id="missed-calls" className={`bd-box ${styles.panel}`} aria-labelledby="shop-requests-title">
        <div className={styles.sectionHead}>
          <div><h2 id="shop-requests-title" ref={requestTitle} tabIndex={-1}>{t.queue}</h2><p className="bd-form-note">{t.queueHelp}</p></div>
          <Button onClick={()=>{setDateError(false);setAdding(true);}}><Plus size={16} aria-hidden="true"/>{t.add}</Button>
        </div>
        {checkingContact && <p className="bd-form-note" role="status">{t.checkingContact}</p>}
        {contactError && <p className="bd-alert" role="alert">{t.contactUnavailable}</p>}
        <div className={styles.views} role="group" aria-label={t.requestModes}>
          {(["open","missed","done","practice"] as const).map(item=><button type="button" key={item} aria-pressed={view===item} onClick={()=>selectView(item)}>{t[item]}</button>)}
        </div>
        {shown.length ? <ul className={styles.requests} role="list">
          {shown.slice(0,visible).map(item=><li key={item.id}>
            <RequestRow item={item} language={language} now={now} blocked={!!item.phone && doNotContact.has(item.phone)} busy={busy || checkingContact}
              update={status=>void changeRequestStatus(item,status)} stop={()=>setStopping(item)}
              read={async()=>{if (await mutate({type:"shop.alert.read",id:item.id,version:item.inboundVersion},t.seen)) requestTitle.current?.focus({preventScroll:true});}}
              prepare={channel=>void prepareContact(item.id,channel)}
              schedule={()=>{setDateError(false);setScheduling(item);}} />
          </li>)}
        </ul> : <Empty title={view==="open" ? t.emptyOpen : view==="missed" ? t.emptyMissed : view==="done" ? t.emptyDone : t.emptyPractice}
          detail={view==="open" ? t.emptyOpenHelp : view==="missed" ? t.emptyMissedHelp : view==="done" ? t.emptyDoneHelp : t.emptyPracticeHelp} />}
        {shown.length>visible && <div className={styles.actions}><Button secondary onClick={()=>setVisible(value=>value+20)}>
          {language==="Hindi" ? "और देखें" : language==="Telugu" ? "మరిన్ని చూడండి" : "Show more requests"}
        </Button></div>}
      </section>
    </>}

    {contact && contactAllowed && <Modal title={contact.channel==="call" ? t.call : t.whatsapp} close={()=>setContact(undefined)}>
      <p className="bd-form-note">{contact.phone}</p>
      <div className={styles.actions}>{contact.channel==="call" ?
        <a className="bd-btn bd-primary" href={`tel:${contact.phone}`}>{t.call}</a> :
        <a className="bd-btn bd-primary" href={`https://wa.me/${contact.phone.slice(1)}?text=${encodeURIComponent(t.followUpMessage(contact.shopName))}`} target="_blank" rel="noreferrer">{t.whatsapp}</a>}
      </div>
      {contact.channel==="whatsapp" && <p className="bd-form-note">{t.whatsappHint}</p>}
    </Modal>}

    {adding && <Modal title={t.add} close={()=>{if (!busy) setAdding(false);}}>
      <form className="bd-form" onSubmit={saveRequest}>
        <label>{t.customerName}<input name="name" required maxLength={100} autoComplete="off" /></label>
        <label>{t.phone}<input name="phone" type="tel" inputMode="tel" required maxLength={25} autoComplete="off" /></label>
        <label>{t.request}<textarea name="request" rows={3} required maxLength={400} /></label>
        <label>{t.due}<input name="dueAt" type="datetime-local" onChange={()=>setDateError(false)} /></label>
        <label className={styles.check}><input type="checkbox" name="permissionToCall" />{t.callPermission}</label>
        <label className={styles.check}><input type="checkbox" name="permissionToMessage" />{t.messagePermission}</label>
        {dateError && <p className="bd-alert" role="alert">{t.invalidTime}</p>}
        <div className={styles.actions}><Button secondary disabled={busy} onClick={()=>setAdding(false)}>{t.cancel}</Button><Button type="submit" busy={busy}>{t.saveRequest}</Button></div>
      </form>
    </Modal>}
    {stopping && <Modal title={t.stopTitle} close={()=>{if (!busy) setStopping(undefined);}}>
      <p className="bd-form-note">{t.stopHelp}</p>
      <div className={`${styles.actions} ${styles.confirm}`}><Button secondary disabled={busy} onClick={()=>setStopping(undefined)}>{t.cancel}</Button>
        <Button busy={busy} onClick={async()=>{
          if (await mutate({type:"shop.request.update",id:stopping.id,status:"opted-out"},t.stopped)) {
            focusRequestsAfterStop.current=true;
            setStopping(undefined);
          }
        }}>{t.stop}</Button>
      </div>
    </Modal>}
    {scheduling && <Modal title={t.changeTime} close={()=>{if (!busy) setScheduling(undefined);}}>
      <form className="bd-form" onSubmit={schedule}>
        <label>{t.due}<input name="dueAt" type="datetime-local" required defaultValue={toIndiaInput(scheduling.dueAt)} onChange={()=>setDateError(false)} /></label>
        {dateError && <p className="bd-alert" role="alert">{t.invalidTime}</p>}
        <div className={styles.actions}><Button secondary disabled={busy} onClick={()=>setScheduling(undefined)}>{t.cancel}</Button><Button type="submit" busy={busy}>{t.saveTime}</Button></div>
      </form>
    </Modal>}
  </div>;
}

function RequestRow({item,language,now,blocked,busy,update,stop,schedule,prepare,read}:{
  item:ShopRequest;language:ShopLanguage;now:number;blocked:boolean;busy:boolean;
  update:(status:"open"|"done")=>void;stop:()=>void;schedule:()=>void;
  prepare:(channel:ContactChannel)=>void;
  read:()=>void;
}) {
  const t=copy[language];
  const phone=item.phone ? canonicalPhone(item.phone) : null;
  const optedOut=blocked || item.status==="opted-out";
  const active=item.status==="open";
  const missed=item.source==="missed-call";
  const canCall=allowedContact(item,"call",blocked);
  const canMessage=allowedContact(item,"whatsapp",blocked);
  const canStop=!!phone && !optedOut && item.source!=="practice";
  const priority=requestPriority(item.dueAt,now);
  const status=optedOut ? t.optedOut : item.status==="done" ? t.done : item.source==="practice" ? t.practice : [t.overdue,t.today,t.untimed,t.later][priority];
  const dueLabel=item.dueAt ? readableTime(item.dueAt,language) : "";
  return <article className={styles.request}>
    <div className={styles.requestHeader}>
      <h3>{missed && item.name===missedCallerName ? phone || t.unknownCaller : item.name}</h3>
      <span className={`bd-pill ${priority===0 && active && !optedOut ? styles.overdue : ""}`}>{status}</span>
    </div>
    <p>{missed && item.request===missedCallNoMessage ? t.noMessage : item.request}</p>
    {missed ? <>
      {phone && item.name!==missedCallerName && <p className="bd-form-note">{phone}</p>}
      <p className={styles.due}>{t.missedLabel} · {t.received} <time dateTime={item.createdAt}>{readableTime(item.createdAt,language)} · {t.indiaTime}</time></p>
      {!optedOut && <p className="bd-form-note">{!phone ? t.noNumber : item.permissionToCall ? t.callRequested : t.noPermission}</p>}
    </> : phone && <p className="bd-form-note">{phone}</p>}
    {dueLabel && <p className={styles.due}><Clock3 size={15} aria-hidden="true"/><time dateTime={item.dueAt}>{dueLabel} · {t.indiaTime}</time></p>}
    <div className={styles.actions}>
      {canCall && <Button secondary disabled={busy} onClick={()=>prepare("call")}><Phone size={15} aria-hidden="true"/>{t.call}</Button>}
      {canMessage && <Button secondary disabled={busy} onClick={()=>prepare("whatsapp")}>
        <MessageCircle size={15} aria-hidden="true"/>{t.whatsapp}
      </Button>}
      {active && <Button secondary disabled={busy} onClick={()=>update("done")}><Check size={15} aria-hidden="true"/>{t.markDone}</Button>}
      {item.status==="done" && !optedOut && <Button secondary disabled={busy} onClick={()=>update("open")}>{t.reopen}</Button>}
      {missed && active && item.ownerAlertAt && !item.alertReadAt && <Button secondary disabled={busy} onClick={read}>{t.markRead}</Button>}
    </div>
    {canStop && <div className={styles.smallActions}>
      {canCall && <button className="bd-textlink" type="button" disabled={busy} onClick={schedule}>{t.changeTime}</button>}
      <button className="bd-textlink" type="button" disabled={busy} onClick={stop}>{t.stop}</button>
    </div>}
  </article>;
}
