"use client";

import { useState } from "react";
import type { LiveReadiness } from "../../lib-live/readiness";
import { api } from "./http";
import { Button, InlineLink } from "./ui";

const copy={
  English:{heading:"Your shop phone",current:"Keep your existing number. No incoming line is connected to CallsWins. Ask your carrier about forwarding only missed or busy calls once you have a verified incoming line.",
    learn:"See Jio’s forwarding example", test:"Check test call connection",again:"Check again",unknown:"The check could not finish. Try again.",
    off:"Live tests need an approved account and calling setup.",unreachable:"The calling connection is unavailable right now. Practice and customer requests still work.",
    reachable:"The test calling connection is reachable.",number:"Add an approved test number before placing a live test call.",settings:"Open phone settings"},
  Hindi:{heading:"आपकी दुकान का फ़ोन",current:"अपना मौजूदा नंबर रखें। CallsWins से आने वाली कॉल की लाइन अभी नहीं जुड़ी है। लाइन की पुष्टि के बाद, अपने फ़ोन सेवा प्रदाता से छूटी या व्यस्त लाइन की कॉल फ़ॉरवर्ड करने के बारे में पूछें।",
    learn:"Jio का कॉल फ़ॉरवर्डिंग उदाहरण देखें", test:"टेस्ट कॉल का कनेक्शन जाँचें",again:"फिर जाँचें",unknown:"जाँच पूरी नहीं हुई। फिर कोशिश करें।",
    off:"लाइव टेस्ट के लिए स्वीकृत खाता और कॉल सेटअप चाहिए।",unreachable:"अभी कॉल कनेक्शन उपलब्ध नहीं है। अभ्यास और ग्राहकों के अनुरोध काम करते हैं।",
    reachable:"टेस्ट कॉल का कनेक्शन उपलब्ध है।",number:"लाइव टेस्ट कॉल से पहले स्वीकृत टेस्ट नंबर जोड़ें।",settings:"फ़ोन सेटिंग खोलें"},
  Telugu:{heading:"మీ దుకాణం ఫోన్",current:"మీ ప్రస్తుత నంబర్‌ను అలాగే ఉంచండి. CallsWins‌కు ఇన్‌కమింగ్ లైన్ ఇంకా కనెక్ట్ కాలేదు. లైన్‌ను నిర్ధారించిన తర్వాత, మిస్సయిన లేదా బిజీ కాల్స్‌ను ఫార్వర్డ్ చేయడం గురించి మీ ఫోన్ సేవా సంస్థను అడగండి.",
    learn:"Jio కాల్ ఫార్వర్డింగ్ ఉదాహరణ చూడండి", test:"టెస్ట్ కాల్ కనెక్షన్‌ను చూడండి",again:"మళ్లీ చూడండి",unknown:"తనిఖీ పూర్తి కాలేదు. మళ్లీ ప్రయత్నించండి.",
    off:"లైవ్ టెస్ట్ కోసం ఆమోదించిన ఖాతా, కాల్ సెటప్ అవసరం.",unreachable:"ప్రస్తుతం కాల్ కనెక్షన్ అందుబాటులో లేదు. ప్రాక్టీస్, కస్టమర్ అభ్యర్థనలు పనిచేస్తాయి.",
    reachable:"టెస్ట్ కాల్ కనెక్షన్ అందుబాటులో ఉంది.",number:"లైవ్ టెస్ట్ కాల్ చేయడానికి ముందు ఆమోదించిన టెస్ట్ నంబర్‌ను జోడించండి.",settings:"ఫోన్ సెట్టింగ్‌లు తెరవండి"},
} as const;

export function ShopCallSetup({canManageRecipients,language="English"}:{canManageRecipients:boolean;language?:keyof typeof copy}) {
  const [result,setResult]=useState<LiveReadiness|null>(null);
  const [busy,setBusy]=useState(false);
  const [failed,setFailed]=useState(false);
  const text=copy[language];
  async function check() {
    setBusy(true);setFailed(false);setResult(null);
    try {setResult(await api<LiveReadiness>("/api/live/readiness"));}
    catch {setFailed(true);}
    finally {setBusy(false);}
  }
  return <section className="bd-box bd-padded" aria-labelledby="shop-phone-title">
    <h2 id="shop-phone-title">{text.heading}</h2>
    <p className="bd-form-note">{text.current}</p>
    <p><a className="bd-textlink" href="https://www.jio.com/help/faq/mobile/services/hd-voice/what-are-different-types-of-call-forwarding/" target="_blank" rel="noreferrer">{text.learn}</a></p>
    {canManageRecipients ? <div className="bd-form">
      <div><Button secondary busy={busy} onClick={()=>void check()}>{result || failed ? text.again : text.test}</Button></div>
      {failed && <p className="bd-form-note" role="status">{text.unknown}</p>}
      {result && <p className="bd-form-note" role="status">{result.status==="reachable" ? text.reachable : result.status==="unreachable" ? text.unreachable : text.off}
        {result.status==="reachable" && !result.approvedRecipients && ` ${text.number}`}</p>}
      <div><InlineLink href="/workspace/connections#phone-numbers">{text.settings}</InlineLink></div>
    </div> : <p className="bd-form-note">{text.off}</p>}
  </section>;
}
