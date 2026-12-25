import { languages, type Language } from "./types";

export const productTopics={
  overview:"What the product does",
  website:"Website and how to find it",
  download:"How to download",
  downloaded:"After the file has downloaded",
  requirements:"Supported devices and versions",
  windows:"Install on Windows",
  mac:"Install on Mac",
  mobile:"Phones and tablets",
  browser:"Use without installing",
  start:"First session after setup",
  audio:"Meeting audio and compatibility",
  microphone:"Microphone troubleshooting",
  permissions:"Permissions and responsible use",
  safety:"Installer warnings",
  resume:"Resume and personalization",
  features:"Modes and features",
  mcq:"MCQ test and permitted use",
  mcqMobile:"MCQ on a phone or in a browser",
  mcqStart:"Starting an MCQ test on desktop",
  mcqMinutes:"How MCQ questions use minutes",
  pricing:"Paid plans",
  subscription:"Subscription and auto-renewal",
  account:"Account and minutes across devices",
  free:"Free trial",
  minutes:"Minute usage and expiry",
  payment:"Payment methods",
  support:"Help and support",
} as const;
export type ProductTopic=keyof typeof productTopics;
export const topicKeys=Object.keys(productTopics) as ProductTopic[];
export type ProductFacts={
  name:string;
  language:Language;
  /** Public, speakable identity. The internal workspace label can be private. */
  spokenName?:string;
  callReason?:string;
  answers:Partial<Record<ProductTopic,string>>;
};

// These strings are spoken verbatim. Validate again when reading owner-editable
// workspace JSON and at the gateway. Never fetch URLs or execute the answers.
export function readProductFacts(value:unknown):ProductFacts|null {
  if (!value || typeof value!=="object" || Array.isArray(value)) return null;
  const {name,language,spokenName,callReason,answers}=value as Partial<ProductFacts>;
  if (typeof name!=="string" || !name.trim() || name.length>80 || !language || !languages.includes(language) ||
      !answers || typeof answers!=="object" || Array.isArray(answers)) return null;
  const clean:ProductFacts={name:name.trim(),language,answers:{}};
  if (spokenName!==undefined) {
    if (typeof spokenName!=="string" || spokenName.length>48 || /[\p{Cc}\p{Cs}<>]/u.test(spokenName)) return null;
    if (spokenName.trim()) clean.spokenName=spokenName.trim().replace(/\s+/gu," ");
  }
  if (callReason!==undefined) {
    if (typeof callReason!=="string" || callReason.length>120) return null;
    if (callReason.trim()) clean.callReason=callReason.trim().replace(/\s+/g," ");
  }
  for (const key of Object.keys(answers)) {
    if (!Object.hasOwn(productTopics,key)) return null;
    const topic=key as ProductTopic;
    const line=answers[topic];
    if (typeof line!=="string" || line.length>360) return null;
    if (line.trim()) clean.answers[topic]=line.trim().replace(/\s+/g," ");
  }
  return clean.answers.overview ? clean : null;
}
