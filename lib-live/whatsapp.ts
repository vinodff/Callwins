import type { DatabaseSync } from "node:sqlite";
import { canonicalPhone } from "../lib/phone";
import { isConfiguredWhatsAppTemplate, sendWhatsAppTemplate, whatsappSendTimeoutMs, type WhatsAppEnv, type WhatsAppSendResult, type WhatsAppTemplate, type WhatsAppTransport } from "./whatsapp-provider";

export { whatsAppSignupEnabled, sendWhatsAppSignupCode, sendWhatsAppSignupWelcome } from "./whatsapp-provider";

const identifier = /^[a-z0-9_-]{1,128}$/i;
const whatsappRouteMaxBytes = 32_000;

export type WhatsAppDeliveryResult = WhatsAppSendResult | {status:"sending"|"blocked"};
type DeliveryJob = { ownerId:string; callId:string; phone:string; consent:true };
type DeliveryOptions = WhatsAppTransport & {now?:()=>number};
type StoredDelivery = { phone:string; status:WhatsAppDeliveryResult["status"]; providerId:string|null; started:number };

function whatsappRoute(ownerId:string, env:WhatsAppEnv):WhatsAppTemplate | undefined {
  const config = env.CALLSWINS_WHATSAPP_ROUTES;
  if (!identifier.test(ownerId) || !config || config.length>whatsappRouteMaxBytes) return;
  try {
    const routes:unknown = JSON.parse(config);
    if (typeof routes!=="object" || !routes || !Object.hasOwn(routes,ownerId)) return;
    const entry=(routes as Record<string,unknown>)[ownerId];
    if (typeof entry!=="object" || !entry) return;
    const {channelId,wabaId,templateName,languageCode,category} = entry as Record<string,unknown>;
    if (typeof templateName!=="string" || typeof languageCode!=="string") return;
    if (category!==undefined && category!=="utility" && category!=="marketing") return;
    const fields={name:templateName,language:languageCode,category} as const;
    const template = typeof channelId==="string" ? {...fields,channelId}
      : typeof wabaId==="string" ? {...fields,wabaId} : undefined;
    if (template && isConfiguredWhatsAppTemplate(template,env)) return template;
  } catch { /* A missing or malformed deployment mapping disables delivery. */ }
}

export function whatsAppEnabled(ownerId:string, env:WhatsAppEnv = process.env) {
  return !!whatsappRoute(ownerId,env);
}

export function createWhatsAppDelivery(db:DatabaseSync, options:DeliveryOptions = {}) {
  const env = options.env ?? process.env;
  const now = options.now ?? Date.now;
  db.exec(`CREATE TABLE IF NOT EXISTS whatsapp_delivery (
    owner_id TEXT NOT NULL, call_id TEXT NOT NULL, phone TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('sending','accepted','failed','unknown','unavailable')),
    provider_id TEXT, started INTEGER NOT NULL, PRIMARY KEY (owner_id, call_id)
  )`);
  const lookup = db.prepare("SELECT phone,status,provider_id AS providerId,started FROM whatsapp_delivery WHERE owner_id=? AND call_id=?");
  const reserve = db.prepare(`INSERT INTO whatsapp_delivery (owner_id,call_id,phone,status,started)
    VALUES (?,?,?,'sending',?) ON CONFLICT (owner_id,call_id) DO NOTHING`);
  const finish = db.prepare("UPDATE whatsapp_delivery SET status=?,provider_id=? WHERE owner_id=? AND call_id=?");
  const find = (ownerId:string,callId:string) => lookup.get(ownerId,callId) as StoredDelivery | undefined;

  function read(stored:StoredDelivery):WhatsAppDeliveryResult {
    const status = stored.status==="sending" && now()-stored.started>whatsappSendTimeoutMs ? "unknown" : stored.status;
    return stored.providerId && status==="accepted" ? {status,providerId:stored.providerId} : {status};
  }

  function status(ownerId:string, callId:string) {
    const stored = find(ownerId,callId);
    return stored && read(stored);
  }

  async function deliver(job:DeliveryJob, authorize:(job:Readonly<DeliveryJob>)=>boolean|Promise<boolean>):Promise<WhatsAppDeliveryResult> {
    const {ownerId,callId,phone,consent} = job;
    if (consent!==true || typeof phone!=="string" || canonicalPhone(phone)!==phone || !identifier.test(ownerId) || !identifier.test(callId)) {
      return {status:"blocked"};
    }
    const existing=find(ownerId,callId);
    if (existing) return existing.phone===phone ? read(existing) : {status:"blocked"};
    if (!whatsappRoute(ownerId,env)) return {status:"unavailable"};
    try {
      if (await authorize({ownerId,callId,phone,consent})!==true) return {status:"blocked"};
    } catch { return {status:"unavailable"}; }
    const template = whatsappRoute(ownerId,env);
    if (!template) return {status:"unavailable"};
    // The durable claim is written before calling the carrier. An interrupted
    // or timed-out attempt is never resent automatically for the same call.
    const claimed=reserve.run(ownerId,callId,phone,now());
    if (!claimed.changes) {
      const concurrent=find(ownerId,callId);
      return concurrent?.phone===phone ? read(concurrent) : {status:"blocked"};
    }
    const result=await sendWhatsAppTemplate(template,phone,{...options,env});
    finish.run(result.status,result.providerId ?? null,ownerId,callId);
    return result;
  }

  return {deliver,status};
}
