"use client";

import { useEffect, useState } from "react";
import { PhoneForwarded } from "lucide-react";
import type { ShopProfile, ShopRequest } from "../../lib/types";
import type { LiveReadiness } from "../../lib-live/readiness";
import { api } from "./http";
import { Button, InlineLink } from "./ui";
import styles from "./Shop.module.css";

type InboundSetup={destination:string|null;configured:boolean;hindiAvailable?:boolean;emailAvailable:boolean;emailAlerts:boolean};
const setupUrl="/api/shop/inbound-setup";

const copy={
  English:{heading:"Missed-call answering",intro:{English:"When you miss a call, the assistant takes a message in English.",Hindi:"When you miss a call, the assistant takes a message in Hindi.",Telugu:"You can practise in Telugu. On a forwarded call, the assistant currently asks the caller to leave their message in English."},
    loading:"Checking your incoming line…",waiting:"Ask your CallsWins administrator to assign an incoming number to this shop. Leave your phone settings as they are until the number appears here.",
    destination:"Your forwarding number",pending:"Your incoming line is assigned. Wait for your CallsWins administrator to finish connecting it before you change your phone settings.",
    forwarding:"On your shop phone, ask your carrier to forward calls to this number when busy or unanswered. Keep “always forward” switched off.",
    testForward:"From a second phone, call your usual shop number. Let it ring out, leave a request, then check Customer requests here. Test once more while your line is busy.",
    undo:"To stop forwarding, turn off the busy and unanswered options with your carrier.",
    awaiting:"Waiting for the first call to reach this line.",received:"A call reached this line. Test each forwarding setting on your shop phone.",
    refresh:"Refresh setup",email:"Email me about missed calls",emailSaved:"Email preference saved.",saveError:"Couldn’t confirm your email preference. Refresh setup and try again.",
    unavailable:"New requests appear in My shop. Ask your administrator to enable email alerts if you also want a message while you are away.",outbound:"Outgoing test calls",
    learn:"See Jio’s forwarding example", test:"Check test call connection",again:"Check again",unknown:"The check could not finish. Try again.",
    off:"Live tests need an approved account and calling setup.",unreachable:"The calling connection is unavailable right now. Practice and customer requests still work.",
    reachable:"The test calling connection is reachable.",number:"Add an approved test number before placing a live test call.",settings:"Open phone settings"},
  Hindi:{heading:"छूटी कॉल का जवाब",intro:{English:"आप फ़ोन न उठा पाएँ तो असिस्टेंट अंग्रेज़ी में ग्राहक की बात सुनकर आपको बता देता है।",Hindi:"आप फ़ोन न उठा पाएँ तो असिस्टेंट हिंदी में ग्राहक की बात सुनकर आपको बता देता है।",Telugu:"प्रैक्टिस तेलुगु में कर सकते हैं। फ़ॉरवर्ड की हुई कॉल पर असिस्टेंट अभी ग्राहक से अंग्रेज़ी में मैसेज छोड़ने को कहता है।"},
    loading:"आने वाली कॉल की लाइन जाँची जा रही है…",waiting:"अपने CallsWins व्यवस्थापक से दुकान के लिए एक इनकमिंग नंबर देने को कहें। नंबर यहाँ दिखने तक फ़ोन की सेटिंग वैसी ही रखें।",
    destination:"आपका फ़ॉरवर्डिंग नंबर",pending:"नंबर मिल गया है। फ़ोन की सेटिंग बदलने से पहले अपने CallsWins व्यवस्थापक को कनेक्शन पूरा करने दें।",
    forwarding:"अपने फ़ोन सेवा प्रदाता से कहें कि लाइन व्यस्त होने या जवाब न मिलने पर कॉल इस नंबर पर भेजें। “सभी कॉल फ़ॉरवर्ड करें” बंद रखें।",
    testForward:"दूसरे फ़ोन से दुकान के सामान्य नंबर पर कॉल करें। घंटी बजने दें, फिर एक अनुरोध छोड़ें और उसे ग्राहकों के अनुरोध में देखें। लाइन व्यस्त होने पर भी जाँचें।",
    undo:"फ़ॉरवर्डिंग रोकने के लिए प्रदाता से व्यस्त और अनुत्तरित कॉल की फ़ॉरवर्डिंग बंद करवाएँ।",
    awaiting:"इस लाइन पर पहली कॉल का इंतज़ार है।",received:"इस लाइन पर कॉल आई है। अपने फ़ोन पर दोनों फ़ॉरवर्डिंग सेटिंग जाँचें।",
    refresh:"सेटअप फिर जाँचें",email:"छूटी कॉल पर मुझे ईमेल भेजें",emailSaved:"ईमेल की पसंद सहेजी गई।",saveError:"ईमेल की पसंद की पुष्टि नहीं हुई। सेटअप रीफ़्रेश करके फिर कोशिश करें।",
    unavailable:"नए अनुरोध मेरी दुकान में दिखेंगे। दुकान से दूर होने पर भी सूचना पाने के लिए अपने व्यवस्थापक से ईमेल अलर्ट चालू करने को कहें।",outbound:"बाहर की जाने वाली टेस्ट कॉल",
    learn:"Jio का कॉल फ़ॉरवर्डिंग उदाहरण देखें", test:"टेस्ट कॉल का कनेक्शन जाँचें",again:"फिर जाँचें",unknown:"जाँच पूरी नहीं हुई। फिर कोशिश करें।",
    off:"लाइव टेस्ट के लिए स्वीकृत खाता और कॉल सेटअप चाहिए।",unreachable:"अभी कॉल कनेक्शन उपलब्ध नहीं है। अभ्यास और ग्राहकों के अनुरोध काम करते हैं।",
    reachable:"टेस्ट कॉल का कनेक्शन उपलब्ध है।",number:"लाइव टेस्ट कॉल से पहले स्वीकृत टेस्ट नंबर जोड़ें।",settings:"फ़ोन सेटिंग खोलें"},
  Telugu:{heading:"మిస్సయిన కాల్స్‌కు సమాధానం",intro:{English:"మీరు ఫోన్ ఎత్తలేకపోతే అసిస్టెంట్ ఇంగ్లీష్‌లో మాట్లాడి, కస్టమర్‌కి ఏం కావాలో నోట్ చేస్తుంది.",Hindi:"మీరు ఫోన్ ఎత్తలేకపోతే అసిస్టెంట్ హిందీలో మాట్లాడి, కస్టమర్‌కి ఏం కావాలో నోట్ చేస్తుంది.",Telugu:"ప్రాక్టీస్ కాల్ తెలుగులో చేయొచ్చు. ఫార్వర్డ్ చేసిన కాల్‌లో మాత్రం ప్రస్తుతానికి ఇంగ్లీష్‌లో మెసేజ్ చెప్పమని అసిస్టెంట్ అడుగుతుంది."},
    loading:"ఇన్‌కమింగ్ లైన్‌ను తనిఖీ చేస్తున్నాం…",waiting:"మీ దుకాణానికి ఇన్‌కమింగ్ నంబర్‌ను కేటాయించమని CallsWins నిర్వాహకుడిని అడగండి. ఆ నంబర్ ఇక్కడ కనిపించే వరకు మీ ఫోన్ సెట్టింగ్‌లను అలాగే ఉంచండి.",
    destination:"మీ ఫార్వర్డింగ్ నంబర్",pending:"మీకు నంబర్ కేటాయించారు. ఫోన్ సెట్టింగ్‌లను మార్చే ముందు CallsWins నిర్వాహకుడు కనెక్షన్ పూర్తి చేసే వరకు వేచి ఉండండి.",
    forwarding:"మీ లైన్ బిజీగా ఉన్నప్పుడు లేదా మీరు ఫోన్ ఎత్తనప్పుడు మాత్రమే కాల్స్‌ను ఈ నంబర్‌కు పంపమని మీ ఫోన్ సేవా సంస్థను అడగండి. అన్ని కాల్స్‌ను ఫార్వర్డ్ చేసే సెట్టింగ్ ఆఫ్‌లో ఉంచండి.",
    testForward:"మరో ఫోన్ నుంచి మీ దుకాణం నంబర్‌కు కాల్ చేయండి. ఫోన్ ఎత్తకుండా ఉండి, ఏజెంట్‌కు ఓ అభ్యర్థన చెప్పండి. అది ఇక్కడ కస్టమర్ అభ్యర్థనల్లో కనిపిస్తుందో చూడండి. మీ లైన్ బిజీగా ఉన్నప్పుడు కూడా పరీక్షించండి.",
    undo:"ఫార్వర్డింగ్ ఆపడానికి బిజీ కాల్స్, ఎత్తని కాల్స్‌కు సంబంధించిన రెండు సెట్టింగ్‌లను ఆఫ్ చేయించండి.",
    awaiting:"ఈ లైన్‌కు మొదటి కాల్ కోసం ఎదురుచూస్తున్నాం.",received:"ఈ లైన్‌కు కాల్ వచ్చింది. మీ ఫోన్‌లో రెండు ఫార్వర్డింగ్ సెట్టింగ్‌లను పరీక్షించండి.",
    refresh:"సెటప్‌ను మళ్లీ చూడండి",email:"మిస్సయిన కాల్స్ గురించి నాకు ఇమెయిల్ పంపండి",emailSaved:"ఇమెయిల్ ఎంపిక సేవ్ అయింది.",saveError:"ఇమెయిల్ ఎంపికను నిర్ధారించలేకపోయాము. సెటప్‌ను మళ్లీ చూసి ప్రయత్నించండి.",
    unavailable:"కొత్త అభ్యర్థనలు నా దుకాణంలో కనిపిస్తాయి. మీరు దూరంగా ఉన్నప్పుడు కూడా సమాచారం అందడానికి ఇమెయిల్ అలర్ట్‌లను ప్రారంభించమని నిర్వాహకుడిని అడగండి.",outbound:"బయటకు చేసే పరీక్ష కాల్స్",
    learn:"Jio కాల్ ఫార్వర్డింగ్ ఉదాహరణ చూడండి", test:"టెస్ట్ కాల్ కనెక్షన్‌ను చూడండి",again:"మళ్లీ చూడండి",unknown:"తనిఖీ పూర్తి కాలేదు. మళ్లీ ప్రయత్నించండి.",
    off:"లైవ్ టెస్ట్ కోసం ఆమోదించిన ఖాతా, కాల్ సెటప్ అవసరం.",unreachable:"ప్రస్తుతం కాల్ కనెక్షన్ అందుబాటులో లేదు. ప్రాక్టీస్, కస్టమర్ అభ్యర్థనలు పనిచేస్తాయి.",
    reachable:"టెస్ట్ కాల్ కనెక్షన్ అందుబాటులో ఉంది.",number:"లైవ్ టెస్ట్ కాల్ చేయడానికి ముందు ఆమోదించిన టెస్ట్ నంబర్‌ను జోడించండి.",settings:"ఫోన్ సెట్టింగ్‌లు తెరవండి"},
} as const;

export function ShopCallSetup({canManageRecipients,language,callLanguage,requests}:{canManageRecipients:boolean;language:keyof typeof copy;callLanguage:ShopProfile["language"];requests:ShopRequest[]}) {
  const [setup,setSetup]=useState<InboundSetup|null>(null);
  const [refresh,setRefresh]=useState(0);
  const [setupFailed,setSetupFailed]=useState(false);
  const [pendingEmail,setPendingEmail]=useState<boolean|null>(null);
  const [saveStatus,setSaveStatus]=useState<"saved"|"error"|null>(null);
  const [result,setResult]=useState<LiveReadiness|null>(null);
  const [busy,setBusy]=useState(false);
  const [failed,setFailed]=useState(false);
  const text=copy[language];
  useEffect(()=>{
    let active=true;
    void api<InboundSetup>(setupUrl).then(value=>{if (active) setSetup(value);})
      .catch(()=>{if (active) setSetupFailed(true);});
    return ()=>{active=false;};
  },[refresh]);
  function reload() {
    setSetup(null);setSetupFailed(false);setSaveStatus(null);setRefresh(value=>value+1);
  }
  async function toggleEmail(checked:boolean) {
    setPendingEmail(checked);setSaveStatus(null);
    try {
      setSetup(await api<InboundSetup>(setupUrl,{emailAlerts:checked}));
      setSaveStatus("saved");
    } catch {setSaveStatus("error");}
    finally {setPendingEmail(null);}
  }
  async function check() {
    setBusy(true);setFailed(false);setResult(null);
    try {setResult(await api<LiveReadiness>("/api/live/readiness"));}
    catch {setFailed(true);}
    finally {setBusy(false);}
  }
  const received=!!setup?.destination && requests.some(row=>row.source==="missed-call" && row.incomingDestination===setup.destination);
  const incomingLanguage=callLanguage==="Hindi" && !setup?.hindiAvailable ? "English" : callLanguage;
  return <section className={`bd-box ${styles.panel}`} aria-labelledby="shop-phone-title">
    <div><h2 id="shop-phone-title">{text.heading}</h2>{(setup || callLanguage!=="Hindi") && <p className="bd-form-note">{text.intro[incomingLanguage]}</p>}</div>
    {!setup && <p role="status">{setupFailed ? text.unknown : text.loading}</p>}
    {setup && <>
      {setup.destination ? <>
        <div className={styles.destination}><PhoneForwarded size={20} aria-hidden="true"/><div><span>{text.destination}</span><strong dir="ltr">{setup.destination}</strong></div></div>
        {setup.configured ? <>
          <ol className={styles.forwardSteps}><li>{text.forwarding}</li><li>{text.testForward}</li></ol>
          <p className="bd-form-note">{text.undo} <a className="bd-textlink" href="https://www.jio.com/help/faq/mobile/services/hd-voice/what-are-different-types-of-call-forwarding/" target="_blank" rel="noreferrer">{text.learn}</a></p>
          <p role="status">{received ? text.received : text.awaiting}</p>
        </> : <p>{text.pending}</p>}
      </> : <p>{text.waiting}</p>}
      {setup.emailAvailable || setup.emailAlerts ? <label className={styles.check}>
        <input type="checkbox" checked={pendingEmail ?? setup.emailAlerts} disabled={pendingEmail!==null} onChange={event=>void toggleEmail(event.target.checked)}/>{text.email}
      </label> : null}
      {!setup.emailAvailable && <p className="bd-form-note">{text.unavailable}</p>}
      {saveStatus && <p role="status">{saveStatus==="error" ? text.saveError : text.emailSaved}</p>}
    </>}
    {(setup || setupFailed) && <div className={styles.actions}><Button secondary disabled={pendingEmail!==null} onClick={reload}>{text.refresh}</Button></div>}
    {canManageRecipients && <details className={styles.extraFacts}><summary>{text.outbound}</summary><div className="bd-form">
      <div><Button secondary busy={busy} onClick={()=>void check()}>{result || failed ? text.again : text.test}</Button></div>
      {failed && <p className="bd-form-note" role="status">{text.unknown}</p>}
      {result && <p className="bd-form-note" role="status">{result.status==="reachable" ? text.reachable : result.status==="unreachable" ? text.unreachable : text.off}
        {result.status==="reachable" && !result.approvedRecipients && ` ${text.number}`}</p>}
      <div><InlineLink href="/workspace/connections#phone-numbers">{text.settings}</InlineLink></div>
    </div></details>}
  </section>;
}
