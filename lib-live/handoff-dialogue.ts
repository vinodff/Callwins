import type { Language } from "../lib/types";
import type { Turn } from "./gateway-protocol";
import type { HandoffContext } from "./handoff-workspace";
import { asksNumberSource, numberSourceReply } from "./conversation-controls";

type Reply={text:string;heard?:()=>void};
export interface HandoffDialogue {
  respond(text:string,turns:readonly Turn[],signal:AbortSignal,language:Language):Promise<Reply|undefined>;
  observe(text:string,turns:readonly Turn[],language:Language):string;
  requested(text:string):boolean;
  bind(speak:(text:string)=>void):void;
  pending():boolean;
  clear():void;
  close():void;
}
export interface HandoffTools {
  available():Promise<{number?:string;callbacks:boolean}>;
  transfer(number:string,context:HandoffContext,signal:AbortSignal):Promise<boolean>;
  callback(context:HandoffContext,when:string,signal:AbortSignal):Promise<void>;
}

const lines={
  Telugu:{
    offer:"మా టీమ్‌తో మాట్లాడతారా?",
    hours:"మా వాళ్లు ఎప్పుడు ఫ్రీ అవుతారో నాకు కచ్చితంగా తెలీదండి.",
    tryNow:"ఇప్పుడు కాల్ కలపమంటారా?",
    askTime:"మీకు ఏ టైమ్‌కి కాల్ చేయమని చెప్పాలి?",
    connect:"మీ డౌట్ ఏంటో చెప్పి, ఇప్పుడే మా టీమ్‌కి కాల్ కలపమంటారా?",
    trying:"ఒక్క క్షణం అండి, మా టీమ్‌కి ట్రై చేస్తున్నా.",
    later:"ఇప్పుడు మా టీమ్‌తో కనెక్ట్ అవ్వడం కుదరట్లేదు. తర్వాత కాల్ చేయమని చెప్పనా?",
    when:"మీకు ఏ టైమ్‌లో కాల్ చేస్తే బాగుంటుంది?",
    confirm:"ఆ టైమ్‌కి ఇదే నంబర్‌కి కాల్ చేయమని మా టీమ్‌కి చెప్పనా?",
    saved:"ఓకే అండి, టీమ్‌కి రిక్వెస్ట్ పెట్టాను. టైమ్ ఇంకా కన్ఫర్మ్ కాలేదు.",
    unavailable:"ఇప్పుడు ఆ రిక్వెస్ట్ తీసుకోలేకపోతున్నా అండి. నేను హెల్ప్ చేయగలనేమో, మీ డౌట్ చెప్పండి.",
    cancel:"సరేనండి, వదిలేద్దాం.",
    same:"ఇదే నంబర్‌కి మాత్రమే కాల్ అడగగలను. ఏ టైమ్ బాగుంటుంది?"
  },
  Hindi:{
    offer:"चाहें तो देखूँ कि हमारी टीम से बात हो सकती है?",
    hours:"टीम कब खाली होगी, इसका पक्का समय मुझे नहीं पता।",
    tryNow:"अभी कॉल मिलाकर देखूँ?",
    askTime:"आपको किस वक़्त कॉल करने को कहूँ?",
    connect:"आपका सवाल बताकर अभी टीम से बात कराऊँ?",
    trying:"एक पल रुकिए, टीम को कॉल लगा रही हूँ।",
    later:"अभी टीम से बात नहीं हो पा रही है। बाद में कॉल करने को कहूँ?",
    when:"आपको कब कॉल करना ठीक रहेगा?",
    confirm:"उस वक्त इसी नंबर पर कॉल करने को कहूँ?",
    saved:"टीम को रिक्वेस्ट भेज दी है। वक्त अभी तय नहीं हुआ है।",
    unavailable:"अभी ये रिक्वेस्ट नहीं ले पा रही हूँ। मैं क्या मदद कर सकती हूँ?",
    cancel:"ठीक है, रहने देते हैं।",
    same:"कॉल सिर्फ़ इसी नंबर पर हो सकती है। कब ठीक रहेगा?"
  },
  English:{
    offer:"Want me to check if you can talk to our team?",
    hours:"I don’t know exactly when the team will be free.",
    tryNow:"Should I try connecting you now?",
    askTime:"What time would work for a callback?",
    connect:"Should I share the topic and try connecting you to our team now?",
    trying:"One moment while I try the team.",
    later:"I can’t get through right now. Would you like a callback instead?",
    when:"When would be a good time to call?",
    confirm:"Shall I ask the team to call this same number at that time?",
    saved:"I’ve passed the request to the team. The time still needs confirmation.",
    unavailable:"I can’t arrange that right now. What can I help with here?",
    cancel:"Sure, let’s leave it there.",
    same:"I can only request a call to this number. When would work?"
  }
};
const script=(language:Language)=>language==="Telugu" || language==="Hindi" ? lines[language] : lines.English;
const clean=(s:string)=>s.normalize("NFC").toLowerCase().replace(/[\u200c\u200d]/gu,"").replace(/[\p{P}\s]+/gu," ").trim();
const positive=/^(?:yes|yes please|yeah|sure|go ahead|connect me|please do|ok(?:ay)?|అవును|అవునండి|సరే|సరేనండి|ఓకే|ఓకేనండి|ఓకె|కలపండి|చేయండి|చెప్పండి|కనెక్ట్ చేయండి|హా|హా అండి|हाँ|हां|ठीक है|कर दीजिए|जी हाँ|avunu|sare)(?: please| అండి| जी)?$/u;
// Backchannels can check availability but never place a call or save a lead.
const explicitYes=/^(?:yes|yes please|అవును|అవునండి|avunu|हाँ|हां|जी हाँ)(?: అండి| जी)?$/u;
const allowTransfer=/^(?:(?:yes |please )?connect me(?: now)?|(?:అవును |సరే )?(?:కలపండి|కాల్ కలపండి|కనెక్ట్ చేయండి)|बात करा दीजिए|कनेक्ट कीजिए)(?: please| అండి| जी)?$/u;
const allowCallback=/^(?:(?:yes |please )?(?:request a callback|call me then)|(?:అవును |సరే )?(?:కాల్ చేయమని చెప్పండి|కాల్ చేయండి|కాల్ బ్యాక్ చేయండి)|कॉल करने को कहिए)(?: please| అండి| जी)?$/u;
// "పర్లేదండి" (that's fine) ends with "లేదండి" (no). Do not drop
// the question that follows it, or treat this courtesy as consent.
const negative=/\b(?:do not|don t|no|cancel|stop|never|not now)\b|వద్దు|అక్కర్లే|చేయక|చెయ్యక|(?<!పర్|పరవా)లేదండి|కాదు|కలపొద్దు|నో థాంక్స్|नहीं|रहने दो|मत करो|vaddu/u;
const decline=/^(?:no|no thanks|no thank you|cancel|stop|not now|don t|వద్దు|వద్దండి|అక్కర్లేదు|లేదండి|కాదు|కలపొద్దు|నో థాంక్స్|नहीं|रहने दो|मत करो|vaddu)(?: please| అండి| जी)?$/u;
const identity=/\b(?:are you|you are|is this|are they|is it|sound like) (?:a )?(?:human|real|live)|(?:మీరు|నువ్వు|మీరు నిజంగా).{0,12}(?:హ్యూమన్|మనిషి|వ్యక్తి)|आप.{0,10}इंसान/u;
const otherTopic=/whats? ?app|వా?ట్స|व्हाट्स/u;
const human=/\b(?:human|real (?:person|agent)|live agent|customer (?:care|service)|supervisor|representative|speak (?:to|with) (?:a |an )?(?:person|agent)|transfer me|talk to someone)\b|(?:team|support|staff|టీమ్|టీం|టిమ్|సపోర్ట్|కస్టమర్ కేర్|ఎవరితోనైనా|మనిషి|ఏజెంట్|टीम|इंसान|एजेंट).{0,30}(?:మాట్లాడ|కలప|కనెక్ట్|కాల్|ఉన్నారా|बात|जो[डड़]|मिला|connect|matlad|maatlaad)|(?:talk|connect|speak|transfer|కనెక్ట్).{0,30}(?:team|staff|support|టీమ్|టీం)|హ్యూమన్ ఏజెంట్|నిజమైన వ్యక్తి|మీరే కాకుండా/u;
const callback=/\b(?:call ?back|call me (?:back|later|at|tomorrow|after|on)|call again (?:later|tomorrow))\b|కాల్ ?బ్యాక్|(?:తర్వాత|రేపు|మళ్లీ|మళ్ళీ|సాయంత్రం|కి|తరవాత).{0,20}కాల్ (?:చెయ్|చేయ|చేస|చేస్త|చెయ్య)|(?:మళ్లీ|తర్వాత) ఫోన్|బ్యాక్ కాల్|(?:बाद में|कल|दोबारा|फिर से).{0,20}कॉल|కాల్ మీ బ్యాక్|(?:tarvata|repu|malli) call/u;
const whenWords=/\b(?:today|tomorrow|later today|morning|afternoon|evening|night|any ?time|any day|asap|in \w+ (?:minutes|hours)|next week|(?:mon|tues|wednes|thurs|fri|satur|sun)day|\d{1,2}(?::\d{2})? *(?:am|pm|o clock)|(?:at|after) \d{1,2})\b|ఈ రోజు|ఇవాళ|రేపు|సాయంత్రం|పొద్దున|మధ్యాహ్నం|ఉదయం|ఏ టైమ్|ఎప్పుడైనా|గంట|నిమిషా|\d{1,2} ?కి|कल|आज|सुबह|शाम|बजे|कभी भी|repu|sayantram/u;
const alternative=/\d(?:[ +()-]*\d){5,}|different (?:phone|number)|another number|వేరే నంబర్|ఇంకో నంబర్|दूसरे नंबर/u;
const commercial=/\p{N}{3}|\p{Sc}|price|pricing|cost|how much|subscription|website|\bplan\b|https?|ధర|ఎంత|రూపాయ|प्राइस|कीमत|रुपए/iu;
const unclear=/సరిగ్గా అర్థం కాలేదు|ఇంకోసారి చెప్తారా|వివరంగా చెప్తారా|సరిగ్గా పట్టుకోలేదు|సరిగ్గా వినిపించలేదు|నాకు ష్యూర్|పక్కాగా తెలీదండి|కన్ఫర్మ్ చేయలేను|I missed that|I don.t have (?:a confirmed answer|that information)|पक्की जानकारी|फिर से कहेंगे/iu;
const priceHeld=/(?:ఆ ధర|ప్రైస్) ఇంకా కన్ఫర్మ్ కాలేదండి|ఆ విషయం మా టీమ్‌తో చెక్ చేయాలండి|That price hasn.t been confirmed yet|Our team needs to confirm that first|इस कीमत की पुष्टि अभी नहीं हुई है|टीम से इसकी पुष्टि करनी होगी/iu;

// "Free" here describes the people, not the product. Resolve this before
// searching commercial facts, without treating the question as permission.
function asksAvailability(text:string,inContext:boolean) {
  const staff=/టీమ్|టీం|మీ వాళ్|మీవాళ్|సపోర్ట్|స్టాఫ్|\b(?:team|staff|support)\b|टीम/u.test(text);
  const implied=inContext && /^(?:(?:మరి|అయితే|వాళ్లు|వాళ్ళు|అండి) )*(?:ఎప్పుడు|ఏ టైమ్|ఎన్ని గంట)|^when (?:are|will) they |^वे कब /u.test(text);
  if (!staff && !implied) return false;
  if (!staff && /ఇంటర్వ్యూ|వెర్షన్|విండోస్|టూల్|సాఫ్ట్వేర్|యాప్|ఎంసీక్యూ|\b(?:mcq|version|windows|interview|app|tool)\b/u.test(text)) return false;
  if (/ట్రయల్|ట్రైయల్|ఆఫర్|ఫ్రీ ప్లాన్|ప్రైస్|ధర|\b(?:trial|plan|offer|price)\b|ट्रायल/u.test(text)) return false;
  return /ఎప్పుడు|ఏ టైమ్|ఎన్ని గంట|\bwhen\b|what time|कब|कितने बजे/u.test(text) &&
    /ఫ్రీగా|ఫ్రీ అవు|ఖాళీ|అందుబాటు|అవైలబుల్|మాట్లాడొచ్చు|\b(?:available|free|reach)\b|खाली|उपलब्ध/u.test(text);
}

// Private staff briefing only names broad topics. Never read caller-supplied
// text, unapproved prices, phone numbers or agent instructions to the other leg.
function contextFor(turns:readonly Turn[],language:Language):HandoffContext {
  for (const turn of [...turns].reverse()) {
    if (turn.speaker!=="Contact") continue;
    const text=clean(turn.text);
    if (asksNumberSource(text)) return {language,topic:"contact source enquiry"};
    if (/price|pricing|cost|billing|subscription|ధర|రేటు|ప్రైస్|ఎంత|कीमत/u.test(text)) return {language,topic:"pricing verification"};
    if (/install|setup|download|ఇన్స్టాల్|ఇన్‌స్టాల్|డౌన్లోడ్|సెటప్|इंस्टॉल/u.test(text)) return {language,topic:"installation"};
    if (/interview|mcq|ఇంటర్వ్యూ|ఎంసీక్యూ/u.test(text)) return {language,topic:"interview features"};
    if (/website|link|వెబ్సైట్|లింక్/u.test(text)) return {language,topic:"website help"};
    if (/visit|property|విజిట్|ప్రాపర్టీ/u.test(text)) return {language,topic:"property enquiry"};
  }
  return {language,topic:"customer support"};
}

type Step="transfer"|"time"|"confirm";
interface Pending {step:Step;context:HandoffContext;number?:string;when?:string;day?:string}
export function createHandoffDialogue(tools:HandoffTools):HandoffDialogue {
  let pending:(Pending & {expires:number})|undefined;
  let offer:string|undefined;
  let active:AbortController|undefined;
  let tried=false;
  let closed=false;
  let notify:((text:string)=>void)|undefined;
  const wantsCallback=(text:string)=>callback.test(text) ||
    /(?:^| )(?:ఫోన్|కాల్) (?:చేయండి|చెయ్యండి|చేయమని చెప్పండి|చేస్తారా) (?:రేపు|తర్వాత|మళ్లీ|తరవాత|సాయంత్రం)(?: అండి)?$/u.test(text) ||
    /(?:^| )రేపు ఫోన్ (?:చేయండి|చెయ్యండి|చేస్తారా)(?: అండి)?$/u.test(text);
  const request=(text:string)=>!negative.test(text) && !identity.test(text) && !otherTopic.test(text) &&
    (human.test(text) || wantsCallback(text));
  function prompt(text:string,next:Pending):Reply {
    return {text,heard(){if (!closed) pending={...next,expires:Date.now()+30_000};}};
  }
  function start(number:string,context:HandoffContext,callbacks:boolean) {
    if (closed || tried) return;
    tried=true;
    const controller=new AbortController();
    active=controller;
    const l=script(context.language);
    void tools.transfer(number,context,controller.signal).catch(()=>false).then(joined=>{
      if (closed || controller.signal.aborted || joined) return;
      active=undefined;
      if (callbacks) offer=l.later;
      notify?.(callbacks ? l.later : l.unavailable);
    });
  }
  return {
    bind(speak){notify=speak;},
    close(){closed=true;this.clear();},
    clear(){active?.abort();active=undefined;pending=undefined;offer=undefined;},
    pending(){return !!(pending || offer || active);},
    requested(input){return request(clean(input));},
    observe(text,turns,language) {
      const last=turns.findLast(row=>row.speaker==="Agent")?.text ?? "";
      const keepAnswer=priceHeld.test(text) || text===numberSourceReply(language);
      if (!keepAnswer && !(unclear.test(text) && unclear.test(last))) return text;
      const l=script(language);
      if (last.includes(l.offer)) return text;
      offer=l.offer;
      return (keepAnswer ? text+" " : "")+offer;
    },
    async respond(input,turns,signal,language) {
      if (signal.aborted || closed) return;
      const text=clean(input);
      const l=script(language);
      const previous=pending && pending.expires>Date.now() ? pending : undefined;
      pending=undefined;
      // An unsolicited "yes" can only request availability after the offer
      // made it into acknowledged history. It can never authorize a dial.
      const offered=offer && turns.findLast(t=>t.speaker==="Agent")?.text.endsWith(offer) ? offer : undefined;
      offer=undefined;
      if (active && positive.test(text)) return {text:l.trying};
      const wasActive=!!active;
      if (active) {active.abort();active=undefined;}
      if (negative.test(text)) return decline.test(text) && (previous || offered || wasActive) ? {text:l.cancel} : undefined;
      if (asksNumberSource(text)) return;
      if (identity.test(text) || otherTopic.test(text)) return;
      if (!text) return;
      const timingQuestion=asksAvailability(text,!!(offered || previous));
      const yes=positive.test(text) || (!!offered && /^(?:పర్లేదండి |సరే )?మాట్లాడతా(?:ను|నండి)?$/u.test(text));
      const confirmTransfer=previous?.step==="transfer" && (explicitYes.test(text) || allowTransfer.test(text));
      const confirmCallback=previous?.step==="confirm" && (explicitYes.test(text) || allowCallback.test(text));
      const requested=request(text);
      const needsCallback=wantsCallback(text) || (offered===l.later && yes);
      const time=whenWords.test(text) && text.length<=100 && !commercial.test(input);
      const timingReply=previous?.step==="time" || previous?.step==="confirm" || offered===l.later;
      if (!timingQuestion && !requested && !confirmTransfer && !confirmCallback && !(yes && (offered || previous)) &&
        !(timingReply && (time || alternative.test(input)))) return;
      const context=previous?.context ?? contextFor(turns,language);
      try {
        if (confirmCallback && previous?.when) {
          await tools.callback(context,previous.when,signal);
          return {text:l.saved};
        }
        if (yes && previous?.step==="confirm") return prompt(l.confirm,previous);
        const available=await tools.available();
        if (closed || signal.aborted) return;
        if (timingQuestion) {
          if (available.number && !tried) return prompt(l.hours+" "+l.tryNow,{step:"transfer",context,number:available.number});
          if (available.callbacks) return prompt(l.hours+" "+l.askTime,{step:"time",context});
          return {text:l.hours};
        }
        if (needsCallback || timingReply) {
          if (!available.callbacks) return {text:l.unavailable};
          if (alternative.test(input)) return prompt(l.same,{step:"time",context});
          if (language==="Telugu" && previous?.step==="time" && yes && !time) {
            // An acknowledgment gives us neither a time nor consent to book.
            return {text:"కాల్‌బ్యాక్ ఇంకా పెట్టలేదండి. ఇంకేమైనా డౌట్స్ ఉన్నాయా?"};
          }
          if (!time) return prompt(l.when,{step:"time",context});
          const bareDay=language==="Telugu" && /రేపు/u.test(text) && !whenWords.test(text.replace(/రేపు/gu,""));
          if (bareDay) return prompt("రేపు ఏ టైమ్‌కి కాల్ చేస్తే మీకు వీలుగా ఉంటుంది?",{step:"time",context,day:"రేపు"});
          const newDay=/రేపు|ఇవాళ|ఈ రోజు|ఎల్లుండి|వారం|వారము|తేదీ|today|tomorrow|repu|day\b|కాసేపట్లో|నిమిషా/u.test(text);
          const day=newDay ? undefined : previous?.day;
          const when=(day ? day+" " : "")+input.trim();
          return prompt(l.confirm,{step:"confirm",context,day,when:when.slice(0,120)});
        }
        if (!available.number || tried) {
          if (available.callbacks) {offer=l.later;return {text:l.later};}
          return {text:l.unavailable};
        }
        const number=available.number;
        if (confirmTransfer && previous?.number===number) {
          return {text:l.trying,heard(){start(number,context,available.callbacks);}};
        }
        return prompt(l.connect,{step:"transfer",context,number});
      } catch {
        return {text:l.unavailable};
      }
    }
  };
}
