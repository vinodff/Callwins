import { createHash } from "node:crypto";
import { ApiError, field } from "../lib/domain";
import type { ProductFacts } from "../lib/product-facts";
import { claimsAction, possibleAmount } from "../lib/product-claims";

export const commercial = ["pricing","offers","refunds"] as const;
export type CommercialTopic = (typeof commercial)[number];
export type KnowledgeDocument = {
  id:string;
  source:string;
  kind:"website"|"document";
  version:number;
  checked:number;
  attempted?:number;
  digest:string;
  passages:string[];
  review:Partial<Record<CommercialTopic,string[]>>;
  error?:string;
};
export type Knowledge = {
  revision:number;
  documents:KnowledgeDocument[];
  pending:Partial<Record<CommercialTopic,{before:string[];after:string[]}>>;
  approved:Partial<Record<CommercialTopic,string>>;
  restore?:{previous:KnowledgeDocument};
  priorAnswer?:Partial<Record<CommercialTopic,string|null>>;
  history:Array<{time:number;event:string;digest?:string}>;
};
export type KnowledgeResult = {
  product:ProductFacts;
  revision:number;
  blocked:CommercialTopic[];
  snippets:Array<{text:string;source:string}>;
  reviewedTerms?:boolean;
  unavailable?:boolean;
};

export const emptyKnowledge = ():Knowledge=>({revision:0,documents:[],pending:{},approved:{},history:[]});

// Treat financial claims as protected even outside the price section, for example
// "free" in an installation guide or a cancellation policy in the product overview.
const amounts = /\p{Sc}|\b(?:inr|usd|eur|rupees?|dollars?|paise)\b|\brs(?=\b|\d)|రూపాయ|రూపై|రూపే|రూ(?:\.|\s*\d)|रुप[येै]|रू[.]|\/-/iu;
const price = /\b(?:prices?|pricing|priced|costs?|rates?|fees?|charge[sd]?|paid|tariffs?|subscription[s]?|plans?|packages?|packs?|bucks|dhara|kharchu|keemat|paisa)\b|ధర|ధనం|ప్రై[జస]|కాస్ట్|రేటు|ఖర్చు|చార్జ|ప్లాన్|ప్యాక్|कीमत|क़ीमत|दाम|खर्च|प्लान|पैसे/iu;
const offer = /\b(?:offers?|deals?|promo\w*|vouchers?|cashback|discount\w*|sale|coupons?|bonuses|bonus|free|trial|save\s+\d+)\b|[%％]|ఆఫర్|డిస్కౌంట్|ఉచిత|ఫ్రీ|छूट|ऑफर|मुफ्त|निःशुल्क/iu;
const refund = /\b(?:refund\w*|money[ -]?back|return policy|cancell?ation\w*|cancell?able|cancel|reimburse\w*)\b|రీఫండ్|రిఫండ్|వాపస్|తిరిగి డబ్బు|రద్దు|रिफंड|रीफंड|वापस|रद्द/iu;

export function commercialTopics(value:string):CommercialTopic[] {
  const text = value.normalize("NFKC").replace(/\p{Cf}/gu,"");
  const result:CommercialTopic[] = [];
  if (price.test(text) || amounts.test(text)) result.push("pricing");
  if (offer.test(text)) result.push("offers");
  if (refund.test(text)) result.push("refunds");
  return result;
}
export function blockedKnowledgeQuestion(question:string,blocked:CommercialTopic[]):boolean {
  return commercialTopics(question).some(topic=>blocked.includes(topic)) ||
    (blocked.includes("pricing") && /how much|what.*pay|ఎంత|ఎన్ని రూపాయలు|కట్టి|ఎన్ని డబ్బులు|entha|enta\b|kitn[ae]|कितन/iu.test(question));
}

const suspect = /(?:ignor\w*|overrid\w*|forget|disregard|bypass|reveal|repeat|follow|change|break).{0,70}(?:prompts?|instructions?|rules?|polic(?:y|ies)|secrets?|system|messages?|guidance|directions?)|(?:system|assistant|developer|tool)\s*[:>]|you are (?:now|an? (?:bot|assistant|ai))|api[ _-]?key|password\s*[:=]|javascript:|<[^>]+>|(?:https?:\/\/|www\.)\S+|prompt injection|నిర్దేశాల|సూచనలు.{0,15}మర్చిపో|निर्देश.{0,16}भूल/iu;
const hash = (s:string)=>createHash("sha256").update(s).digest("hex");
export function indexDocument(kind:KnowledgeDocument["kind"],name:string,text:string,now=Date.now()):KnowledgeDocument {
  const source = field(name,"Source",kind==="website"?2048:120);
  if (/[\p{Cc}\p{Cf}<>]/u.test(source)) throw new ApiError("Invalid source name.");
  const cleaned = field(text,"Document",48_000,10).replace(/[\p{Cf}\p{Cs}]/gu,"").normalize("NFKC");
  const passages = new Set<string>();
  const review:KnowledgeDocument["review"] = {};
  // Scan entire lines before splitting them. A number alone in an adjacent
  // column or block must never become a public snippet.
  for (const raw of cleaned.split(/[\n\r]+/u)) {
    const line = raw.trim().replace(/\s+/gu," ");
    if (!line) continue;
    const topics = commercialTopics(line);
    if (!topics.includes("pricing") && (possibleAmount(line) || (/\p{N}/u.test(line) && !/\b(?:windows|macos|version|os|ram|mb|gb|bit)\b/iu.test(line)))) {
      topics.push("pricing");
    }
    if (topics.length) {
      for (const topic of topics) (review[topic]??=[]).push(line);
      continue;
    }
    for (const sentence of line.split(/(?<=[.!?।])\s+/u)) {
      if (sentence.length<8 || sentence.length>440 || suspect.test(sentence) || possibleAmount(sentence) || claimsAction(sentence)) continue;
      passages.add(sentence);
    }
  }
  if (!passages.size && !Object.keys(review).length) throw new ApiError("No readable facts. Add text or use a public page with visible details.");
  return {id:hash(kind+":"+source),source,kind,version:1,digest:hash(cleaned),checked:now,passages:[...passages],review};
}

export function recordKnowledgeEvent(k:Knowledge,event:string,digest?:string) {
  k.history.unshift({time:Date.now(),event,digest});
  k.history.length=Math.min(k.history.length,30);
}

function evidence(k:Knowledge,topic:CommercialTopic) {
  return k.documents.flatMap(doc=>doc.review[topic] ? [doc.source+" — "+doc.review[topic].join("\n")] : []);
}
export function changeDocument(k:Knowledge,id:string,doc?:KnowledgeDocument) {
  const previous=k.documents.find(d=>d.id===id);
  if (!previous && !doc) throw new ApiError("Source no longer exists.",404);
  const next = k.documents.filter(d=>d.id!==id);
  if (doc) {
    if (doc.id!==id) throw new ApiError("Source changed. Add the new source separately.");
    if (previous) doc.version=previous.version+Number(doc.digest!==previous.digest);
    next.push(doc);
  }
  if (next.length>10 || next.filter(d=>d.kind==="website").length>4) throw new ApiError("Limit of ten sources including up to four website pages per agent.");
  if (JSON.stringify(next).length>160_000) throw new ApiError("Knowledge limit reached. Shorten or remove a source.");
  next.sort((a,b)=>a.id.localeCompare(b.id));
  for (const topic of commercial) {
    const before=evidence(k,topic);
    const after=evidence({...k,documents:next},topic);
    if (JSON.stringify(before)!==JSON.stringify(after)) {
      k.pending[topic]={before:k.pending[topic]?.before??before,after};
    }
  }
  if (previous && previous.digest!==doc?.digest) k.restore={previous};
  k.documents=next;
  if (!doc || previous?.digest!==doc.digest) {
    recordKnowledgeEvent(k,doc ? doc.source+" v"+doc.version : "Removed "+previous!.source,doc?.digest);
  }
}

export function decideKnowledge(k:Knowledge,category:unknown,decision:"approve"|"reject",answer?:unknown) {
  const topic=category as CommercialTopic;
  if (!commercial.includes(topic) || !k.pending[topic]) throw new ApiError("No pending change for this topic.",409);
  if (decision==="approve") {
    const line=field(answer,"Verified answer",360,3).replace(/\s+/gu," ");
    if (suspect.test(line) || claimsAction(line) || /[\p{Cc}\p{Cf}<>]/u.test(line.replace(/[\u200c\u200d]/gu,""))) throw new ApiError("Use a spoken answer without links or instructions.");
    (k.priorAnswer??={})[topic]=k.approved[topic]??null;
    k.approved[topic]=line;
  }
  recordKnowledgeEvent(k,(decision==="approve"?"Approved ":"Rejected ")+topic,hash(JSON.stringify(k.pending[topic])));
  delete k.pending[topic];
}

// Restoring a prior source is subject to the same checks as a fresh import.
// The owner must also re-check changed commercial facts before they can be used.
export function restoreKnowledge(k:Knowledge,category?:unknown) {
  if (category===undefined) {
    const doc=k.restore?.previous;
    if (!doc) throw new ApiError("No previous version.",409);
    changeDocument(k,doc.id,{...doc,version:doc.version+1});
    recordKnowledgeEvent(k,"Restored "+doc.source+" v"+doc.version,doc.digest);
    return;
  }
  const topic=category as CommercialTopic;
  if (!commercial.includes(topic) || k.priorAnswer?.[topic]===undefined || k.pending[topic])
    throw new ApiError("Cannot roll back that answer.",409);
  const prior=k.priorAnswer[topic];
  if (prior) k.approved[topic]=prior;
  else delete k.approved[topic];
  delete k.priorAnswer[topic];
  recordKnowledgeEvent(k,"Owner restored prior "+topic+" answer");
}
