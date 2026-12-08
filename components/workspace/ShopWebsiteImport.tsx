"use client";

import { useId, useState, type FormEvent } from "react";
import { shopFactLimits } from "../../lib/shop-facts";
import type { ShopFacts, ShopProfile } from "../../lib/types";
import { api, RequestError } from "./http";
import { Button } from "./ui";
import styles from "./Shop.module.css";

type FactKey = keyof ShopFacts;
type WebsiteFact = {value:string;source:string};
type WebsiteDraft = {pages:string[];facts:Partial<Record<FactKey,WebsiteFact>>};
const keys = Object.keys(shopFactLimits) as FactKey[];
const copy = {
  English: {
    title:"Import from a website", intro:"Paste your public business website to look for shop details.",
    website:"Business website", scan:"Find shop details", busy:"Reading your website…",
    review:"Review website details", reviewHelp:"Select the details you want to use. Fields with existing text start unchecked.",
    current:"Currently in your form", source:"View source", missing:"Still to fill in",
    use:"Apply selected details", applied:"Details added to your form. Check them, then select Save shop details.",
    empty:"No usable business details were found. Try a page about your services or add the details yourself.",
    invalid:"Enter a public HTTPS website, such as https://example.com.",
    failed:"The website could not be read. Check the address, try again, or add the details yourself.",
    wait:"Wait a few seconds, then try again.",
    signIn:"Sign in again before importing a website.",
  },
  Hindi: {
    title:"वेबसाइट से जानकारी लें", intro:"दुकान की जानकारी ढूँढने के लिए अपनी सार्वजनिक वेबसाइट का पता डालें।",
    website:"कारोबार की वेबसाइट", scan:"जानकारी ढूँढें", busy:"वेबसाइट देख रहे हैं…",
    review:"वेबसाइट से मिली जानकारी देखें", reviewHelp:"जो जानकारी रखना चाहें, उसे चुनें। जिन फ़ील्ड में पहले से जानकारी है, वे अपने आप नहीं चुनी जाएँगी।",
    current:"फ़ॉर्म में अभी", source:"स्रोत देखें", missing:"ये जानकारी भरनी बाकी है",
    use:"चुनी हुई जानकारी फ़ॉर्म में डालें", applied:"जानकारी फ़ॉर्म में जुड़ गई। उसे जाँचें और फिर दुकान की जानकारी सहेजें।",
    empty:"वेबसाइट पर काम की जानकारी नहीं मिली। सेवाओं वाला पेज आज़माएँ या जानकारी ख़ुद भरें।",
    invalid:"सार्वजनिक HTTPS वेबसाइट डालें, जैसे https://example.com।",
    failed:"वेबसाइट नहीं खुल सकी। पता जाँचकर फिर कोशिश करें या जानकारी ख़ुद भरें।",
    wait:"कुछ सेकंड रुककर फिर कोशिश करें।",
    signIn:"वेबसाइट से जानकारी लेने के लिए फिर साइन इन करें।",
  },
  Telugu: {
    title:"వెబ్‌సైట్ నుంచి వివరాలు తీసుకోండి", intro:"షాప్ వివరాలు వెతకడానికి మీ పబ్లిక్ వెబ్‌సైట్ అడ్రస్ ఇవ్వండి.",
    website:"వ్యాపారం వెబ్‌సైట్", scan:"షాప్ వివరాలు వెతకండి", busy:"వెబ్‌సైట్ చూస్తున్నాం…",
    review:"వెబ్‌సైట్‌లో దొరికిన వివరాలు చూడండి", reviewHelp:"మీకు కావాల్సిన వివరాలు ఎంచుకోండి. మీరు ఇప్పటికే నింపిన ఫీల్డ్‌లు ముందే ఎంపిక కావు.",
    current:"ఇప్పుడు మీ ఫామ్‌లో", source:"మూలం చూడండి", missing:"ఇంకా నింపాల్సిన వివరాలు",
    use:"ఎంచుకున్న వివరాలు ఫామ్‌లో పెట్టండి", applied:"వివరాలు ఫామ్‌లోకి వచ్చాయి. చెక్ చేసి షాప్ వివరాలు సేవ్ చేయండి.",
    empty:"వెబ్‌సైట్‌లో ఉపయోగపడే వివరాలు దొరకలేదు. సేవల పేజీని ప్రయత్నించండి లేదా మీరే వివరాలు నింపండి.",
    invalid:"https://example.com లాంటి పబ్లిక్ HTTPS వెబ్‌సైట్ ఇవ్వండి.",
    failed:"వెబ్‌సైట్‌ను చూడలేకపోయాము. అడ్రస్ చెక్ చేసి మళ్లీ ప్రయత్నించండి లేదా మీరే వివరాలు నింపండి.",
    wait:"కొన్ని సెకన్లు ఆగి మళ్లీ ప్రయత్నించండి.",
    signIn:"వెబ్‌సైట్ నుంచి వివరాలు తీసుకోవడానికి మళ్లీ సైన్ ఇన్ చేయండి.",
  },
} as const;

function websiteUrl(value:string) {
  const input=value.trim();
  try {
    const url=new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(input) ? input : "https://"+input);
    return url.protocol==="https:" && !url.username && !url.password && !url.port && url.hostname.includes(".") ? url.href : null;
  } catch { return null; }
}

interface Props {
  language:ShopProfile["language"];
  fields:ShopFacts;
  labels:Record<FactKey,string>;
  disabled:boolean;
  onApply:(values:Partial<ShopFacts>)=>void;
}

export function ShopWebsiteImport({language,fields,labels,disabled,onApply}:Props) {
  const t=copy[language];
  const titleId=useId();
  const helpId=useId();
  const [website,setWebsite]=useState("");
  const [scanning,setScanning]=useState(false);
  const [error,setError]=useState<"invalid"|"failed"|"wait"|"signIn">();
  const [facts,setFacts]=useState<WebsiteDraft["facts"]>();
  const [selected,setSelected]=useState<Partial<Record<FactKey,boolean>>>({});
  const [applied,setApplied]=useState(false);
  const candidates=keys.flatMap(key=>{
    const fact=facts?.[key];
    const source=typeof fact?.source==="string" && fact.source.startsWith("https://") ? websiteUrl(fact.source) : null;
    const value=typeof fact?.value==="string" ? fact.value.trim() : "";
    return source && value && value.length<=shopFactLimits[key] ? [{key,source,value}] : [];
  });
  const missing=keys.filter(key=>!fields[key].trim() && !candidates.some(item=>item.key===key));
  const isSelected=(key:FactKey,value:string)=>(selected[key] ?? !fields[key].trim()) && value!==fields[key];
  const chosen=candidates.filter(({key,value})=>isSelected(key,value));

  async function scan(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const url=websiteUrl(website);
    setApplied(false);
    setFacts(undefined);
    setSelected({});
    if (!url) { setError("invalid"); return; }
    setScanning(true);
    setError(undefined);
    try {
      const result=await api<WebsiteDraft>("/api/shop/website-import",{url});
      setFacts(result.facts ?? {});
    } catch (problem) {
      setError(problem instanceof RequestError && problem.status===429 ? "wait" : problem instanceof RequestError && problem.status===401 ? "signIn" : "failed");
    } finally {
      setScanning(false);
    }
  }

  function apply() {
    onApply(Object.fromEntries(chosen.map(({key,value})=>[key,value])));
    setSelected({});
    setApplied(true);
  }

  return <section className={styles.websiteImport} aria-labelledby={titleId}>
    <div><h3 id={titleId}>{t.title}</h3><p className="bd-form-note" id={helpId}>{t.intro}</p></div>
    <form className={`bd-form ${styles.websiteForm}`} onSubmit={scan}>
      <label>{t.website}<input value={website} onChange={event=>{
        setWebsite(event.target.value);
        setFacts(undefined);
        setSelected({});
        setError(undefined);
        setApplied(false);
      }} required maxLength={2048} inputMode="url" autoComplete="url" autoCapitalize="off" spellCheck={false}
        placeholder="example.com" disabled={disabled || scanning} aria-describedby={helpId} aria-invalid={error==="invalid"}/></label>
      <Button secondary type="submit" busy={scanning} disabled={disabled}>{t.scan}</Button>
    </form>
    {error && <p className="bd-alert" role="alert">{t[error]}</p>}
    <p className={scanning || facts && !candidates.length || applied ? "bd-form-note" : "bd-sr"} role="status">
      {scanning ? t.busy : applied ? t.applied : facts ? candidates.length ? t.review : t.empty : ""}
    </p>
    {candidates.length>0 && <fieldset className={styles.websiteReview}>
      <legend>{t.review}</legend>
      <p className="bd-form-note">{t.reviewHelp}</p>
      <ul className={styles.websiteFacts} role="list">{candidates.map(({key,source,value})=><li key={key}>
        <label className={styles.websiteFactChoice}>
          <input type="checkbox" checked={isSelected(key,value)} disabled={disabled || value===fields[key]} onChange={event=>{
            const checked=event.target.checked;
            setApplied(false);
            setSelected(current=>({...current,[key]:checked}));
          }} />
          <span><strong>{labels[key]}</strong><span className={styles.websiteFactValue} dir="auto">{value}</span>
            {fields[key].trim() && fields[key]!==value && <small>{t.current} <span dir="auto">{fields[key]}</span></small>}
          </span>
        </label>
        <a className="bd-textlink" href={source} target="_blank" rel="noreferrer" aria-label={`${t.source} · ${labels[key]}`}>{t.source}</a>
      </li>)}</ul>
      {missing.length>0 && <p className="bd-form-note">{t.missing} · {missing.map(key=>labels[key]).join(", ")}</p>}
      <div className={styles.actions}><Button secondary disabled={disabled || !chosen.length} onClick={apply}>{t.use}</Button></div>
    </fieldset>}
  </section>;
}
