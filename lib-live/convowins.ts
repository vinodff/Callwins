import { createHmac } from "node:crypto";
import { ApiError } from "../lib/domain";
import { productTopics, type ProductTopic } from "../lib/product-facts";
import { possibleAmount } from "../lib/product-claims";
import { remoteOwnerEmail } from "../lib/remote";
import { commercialTopics, type KnowledgeResult } from "./knowledge";

const endpoint = "https://eegygcoubzddcovbwgbz.supabase.co/functions/v1/callwins";
type Send = {link:string;call:string;phone:string;language:string;consent:true};
type Operation = {action:"status"} | {action:"connect";website?:string} | {action:"disconnect";link:string} |
  (Send & ({action:"send"} | {action:"sendDetails";details:string}));
type Result = {connected?:boolean;link?:string;website?:string;sender?:string;issue?:string;error?:string;
  status?:"accepted"|"blocked"|"unavailable"|"unknown"|"sending";latest?:unknown};

const help={
  Telugu:"ప్రైస్ గురించి మా టీమ్‌తో చెక్ చేయాలంటే ఇక్కడే అడగండి.",
  Hindi:"दाम की पुष्टि के लिए हमारी टीम को यहीं लिख सकते हैं।",
  English:"Reply here if you’d like our team to check the price.",
};
type FollowupLanguage=keyof typeof help;

export function whatsAppSelection(data:Record<string,unknown>) {
  const {language,topics,consent,stepId,confirmedAt}=data;
  // A grant enables the feature. Only the separate, heard-offer confirmation
  // on the authenticated gateway authorizes an individual message.
  if (consent!==true || typeof stepId!=="string" || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(stepId) ||
      typeof confirmedAt!=="number" || !Number.isSafeInteger(confirmedAt) || Math.abs(Date.now()-confirmedAt)>45_000 ||
      typeof language!=="string" || !Object.hasOwn(help,language) || !Array.isArray(topics) || !topics.length ||
      topics.length>3 || topics.some(key=>typeof key!=="string" || !Object.hasOwn(productTopics,key))) return;
  return {language:language as FollowupLanguage,topics:[...new Set(topics)] as ProductTopic[]};
}

// ConvoWins appends the connected website. Disallow a second address, control
// characters and template markup in owner-authored or synced answers.
const unsafeDetail=/[\p{Cc}\p{Cs}<>{}@\u202a-\u202e\u2066-\u2069]|:\/\/|www\.|[\p{L}\p{M}\p{N}-]+\.[a-z]{2,}\b/iu;
export function requestedDetails(
  knowledge:Pick<KnowledgeResult,"product"|"blocked"|"unavailable">,topics:ProductTopic[],language:FollowupLanguage,
) {
  const blocked=new Set(knowledge.blocked);
  const answers=knowledge.product.answers;
  const priceWithheld=(blocked.has("pricing") || knowledge.unavailable===true) && topics.includes("pricing");
  const note=priceWithheld ? help[language] : "";
  const lines:string[]=[];
  function add(topic:ProductTopic) {
    if (topic==="website" || (topic==="pricing" && priceWithheld)) return;
    const line=answers[topic]?.replace(/\s+/gu," ").trim();
    if (!line || lines.includes(line) || unsafeDetail.test(line) ||
      ((blocked.has("pricing") || knowledge.unavailable) && possibleAmount(line)) ||
      ((blocked.has("pricing") || knowledge.unavailable) && /\p{N}{3,}/u.test(line)) ||
      commercialTopics(line).some(key=>blocked.has(key) || knowledge.unavailable) ||
      [...lines,line,note].join(" ").length>800) return;
    lines.push(line);
  }
  for (const topic of topics) add(topic);
  if (!lines.length && !(topics.length===1 && topics[0]==="website")) add("overview");
  if (note) lines.push(note);
  return {details:lines.join(" "),priceWithheld};
}

export function bridgeReady() {
  return process.env.CALLWINS_DISABLE_WHATSAPP!=="true" && !!process.env.TAALPOST_CALL_ACTIONS_URL && (process.env.CONVOWINS_CALL_KEY?.trim().length ?? 0)>=32;
}

export async function convoWins(owner:string, prepare:Operation | (()=>Promise<Operation>),signal?:AbortSignal):Promise<Result> {
  const secret = process.env.CONVOWINS_CALL_KEY?.trim();
  if (!secret || !bridgeReady()) throw new ApiError("ConvoWins is not configured.",503);
  const email = await remoteOwnerEmail(owner);
  if (!email) throw new ApiError("Verify your CallWins email first.",403);
  if (signal?.aborted) return {status:"blocked"};
  const operation=typeof prepare==="function" ? await prepare() : prepare;
  if (signal?.aborted) return {status:"blocked"};
  const payload = JSON.stringify({...operation,owner,email,time:Date.now()});
  const signature = createHmac("sha256",secret).update(payload).digest("hex");
  const timeout=AbortSignal.timeout(8500);
  const response = await fetch(endpoint,{method:"POST",redirect:"error",cache:"no-store",signal:signal ? AbortSignal.any([signal,timeout]) : timeout,
    headers:{"content-type":"application/json","x-callwins-signature":signature},body:payload});
  const result:Result = await response.json();
  if (!response.ok) throw new ApiError(response.status===409 && result.error || "Could not reach ConvoWins. Check Integrations.",503);
  return result;
}

export async function requireConvoWins(owner:string,website:unknown) {
  const result = await convoWins(owner,{action:"status"});
  if (!result.connected || !result.link || !website || website!==result.website) throw new ApiError("Connect ConvoWins in Integrations before calling.",409);
  return result.link;
}
