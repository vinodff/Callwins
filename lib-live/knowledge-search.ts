import type { ProductFacts, ProductTopic } from "../lib/product-facts";
import { possibleAmount } from "../lib/product-claims";
import { blockedKnowledgeQuestion, commercial, commercialTopics, type CommercialTopic, type Knowledge, type KnowledgeResult } from "./knowledge-policy";

// Sparse concept vectors keep mixed-script queries offline. Strong matches in the
// lexical index can recover exact error codes and names absent from the ontology.
const concepts=[
  /install\w*|set[ -]?up|configure|ఇన్[స్]*టాల్|ఇన్స్టాల్|సెటప్|इंस्टॉल|स्थापित/iu,
  /download|get the app|డౌన్[ -]?లోడ్|डाउनलोड/iu,
  /permission|allow access|access denied|పర్మిష|అనుమతి|अनुमति/iu,
  /\bmac(?:book|os)?\b|apple|మ్యాక్|मैक/iu,
  /windows|విండోస్|विंडोज/iu,
  /\bphone|mobile|smartphone|android|iphone|మొబైల్|ఫోన్|फ़ोन|फोन|मोबाइल/iu,
  /resume|curriculum vitae|\bcv\b|సీ ?వీ|రెజ్యూ|రెస్యూమ్|రిజ్యూమ్|रिज्यूमे/iu,
  /microphone|\bmic\b|మైక్|మైక్రోఫోన్|माइक/iu,
  /audio|sound|hear|voice|వినిపి|సౌండ్|ఆడియో|आवाज़|आवाज|सुनाई/iu,
  /browser|chrome|firefox|బ్రౌజర్|ब्राउज़र/iu,
  /login|log in|sign[ -]?in|account|లాగిన్|అకౌంట్|लॉगिन/iu,
  /interview|ఇంటర్వ్యూ|इंटरव्यू/iu,
  /support|helpdesk|contact|సపోర్ట్|సహాయం|సంప్రదించ|सहायता|संपर्क/iu,
  /meeting|zoom|teams|మీటింగ్|मीटिंग/iu,
  /privacy|private|secure|safe|డేటా|సేఫ్|సెక్యూరిటీ|सुरक्षित/iu,
  /language|telugu|hindi|english|భాష|తెలుగు|भाषा|हिंदी/iu,
  /trouble|error|crash|not working|fix|పనిచేయ|పని చేయ|ఎర్రర్|దోషం|काम नहीं/iu,
  /minute|expiry|expire|validity|మినిట|గడువు|నిమిష|मिनट/iu,
  /attach|upload|అప్[ -]?లోడ్|అప్లోడ్|अपलोड/iu,
  /mcq|multiple choice|ఎంసీక్యూ/iu,
];
const stop=/^(?:what|where|when|for|you|the|how|will|can|are|with|this|that|have|there|and|about|does|from|need|could|tell|please|want|work|help|ఎలా|ఏంటి|ఏమి|చెప్పు|చేయాలి|కావాలి|నాకు|क्या|कैसे)$/iu;

function terms(value:string) {
  return new Set((value.toLowerCase().normalize("NFKC").match(/[\p{L}\p{M}\p{N}]+/gu)??[])
    .filter(word=>word.length>=3&&!stop.test(word)));
}
function vector(value:string) {
  return new Set(concepts.flatMap((pattern,i)=>pattern.test(value)?[i]:[]));
}
function rank(k:Knowledge,question:string) {
  const words=[...terms(question)];
  const intent=[...vector(question)];
  if (!words.length && !intent.length) return [];
  const docs=k.documents.flatMap(doc=>doc.passages.map(text=>({text,source:doc.source,words:terms(text),intent:vector(text)})));
  const idf=words.map(word=>Math.log(1+(docs.length+1)/(1+docs.filter(doc=>doc.words.has(word)).length)));
  const total=idf.reduce((a,b)=>a+b,0)||1;
  const scored=docs.map(doc=>{
    const exact=words.reduce((sum,word,i)=>sum+(doc.words.has(word)?idf[i]:0),0)/total;
    const hits=intent.filter(t=>doc.intent.has(t)).length;
    const semantic=hits/Math.sqrt(intent.length*doc.intent.size||1);
    const score=exact*.55+semantic*.45;
    return {text:doc.text,source:doc.source,score,eligible:intent.length ? hits>0 && hits*2>=intent.length : exact>=.45};
  }).filter(d=>d.eligible && d.score>=.2).sort((a,b)=>b.score-a.score);
  const seen=new Set<string>();
  return scored.flatMap(({text,source})=>{
    if (seen.has(text)) return [];
    seen.add(text);
    return [{text,source}];
  }).slice(0,3);
}

export function answerKnowledge(k:Knowledge,base:ProductFacts,question:string,unavailable=false,now=Date.now()):KnowledgeResult {
  const stale=k.documents.some(d=>d.kind==="website" && (!!d.error || now-d.checked>36*60*60*1000));
  const blocked=commercial.filter(topic=>unavailable || stale || !!k.pending[topic]);
  const product:ProductFacts={...base,answers:{...base.answers}};
  const protectedTopics=commercial.filter(topic=>blocked.includes(topic)||k.approved[topic]);
  const unsafe=(line:string,topics:CommercialTopic[])=>commercialTopics(line).some(topic=>topics.includes(topic)) ||
    (topics.includes("pricing") && possibleAmount(line));
  for (const key of Object.keys(product.answers) as ProductTopic[]) {
    if ((key==="pricing" && protectedTopics.includes("pricing")) || (key==="free" && protectedTopics.includes("offers")) ||
        unsafe(product.answers[key]!,protectedTopics)) delete product.answers[key];
  }
  if (product.callReason && unsafe(product.callReason,protectedTopics)) delete product.callReason;
  if (!product.answers.overview) product.answers.overview=base.name;
  const reviewed:KnowledgeResult["snippets"]=[];
  for (const topic of commercial) {
    const line=k.approved[topic];
    if (!line || blocked.includes(topic) || unsafe(line,blocked)) continue;
    if (topic==="pricing") product.answers.pricing=line;
    if (blockedKnowledgeQuestion(question,[topic])) reviewed.push({text:line,source:"Owner-approved "+topic});
  }
  const snippets=blockedKnowledgeQuestion(question,blocked) || unavailable ? [] :
    reviewed.length ? reviewed : rank(k,question.slice(-1000));
  return {product,revision:k.revision,blocked,snippets,...(snippets===reviewed ? {reviewedTerms:true} : {}),...(unavailable?{unavailable:true}:{})};
}
