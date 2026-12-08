import { createHmac, timingSafeEqual } from "node:crypto";
import { ApiError } from "../lib/domain";
import { canonicalPhone } from "../lib/phone";
import type { ShopProfile, ShopRequest } from "../lib/types";

type Shop = { ownerId: string; name: string; destination: string; shopNumber?: string; language?: ShopProfile["language"] };
type Store = {
  getInboundShop(destination: string, callId: string): Promise<Shop | null>;
  findBoundInboundShop(callId: string): Promise<Shop | null>;
  saveInboundRequest(input: {
    ownerId: string; destination: string; callId: string; caller?: string; need?: string; callbackRequested?: boolean;
  }): Promise<Pick<ShopRequest, "permissionToCall">>;
};
type Config = { origin: string; token: string; path?: string; hindiEnabled?: boolean };
type GatherStep = "need" | "callback";
const prefix = "/api/inbound/";
const maxFormBytes = 32_768;

export function inboundVoiceConfig(callbackBase = process.env.CALLSWINS_INBOUND_CALLBACK_BASE): Config | null {
  const token = process.env.VOBIZ_AUTH_TOKEN?.trim();
  try {
    const origin = new URL(callbackBase || process.env.TAALPOST_PUBLIC_ORIGIN || "");
    if (!token || origin.protocol !== "https:" || origin.username || origin.password
      || origin.search || origin.hash) return null;
    if (!callbackBase && origin.pathname !== "/") return null;
    if (callbackBase && !/^\/(?:[\w.-]+\/)*[\w.-]+\/?$/.test(origin.pathname)) return null;
    return { origin: origin.origin, token, path: callbackBase ? origin.pathname.replace(/\/?$/, "/") : prefix, hindiEnabled: process.env.CALLSWINS_INBOUND_HINDI === "true" };
  } catch { return null; }
}

export function inboundVoiceConfigured() {
  return inboundVoiceConfig() !== null;
}

class InputError extends Error {
  constructor(readonly status: number) { super(); }
}

function xml(content: string, status = 200) {
  return new Response(`<?xml version="1.0" encoding="UTF-8"?><Response>${content}</Response>`, {
    status, headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}

function escapeXml(text: string) {
  return text.replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, "")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");
}

const dialogue = {
  "en-IN": {
    greeting: (name: string) => `Hi, you've reached ${name}. I'm the shop's AI assistant. The team's busy. What would you like me to pass on?`,
    shortcut: "Or press one if you'd like a call back.",
    privateNumber: "Your number isn't showing, but you can still leave a message.",
    englishMessage: "Please leave your message in English.",
    missed: "I didn't catch that.",
    saved: "Got it. Your message is saved for the team.",
    confirm: (digits: string) => `Should the team call you back on the number ending in ${digits}? Press one for yes. Otherwise, you can hang up.`,
    requested: "I've asked the shop to call you back. Thanks for calling.",
    unavailable: "A callback to this number is unavailable. Thanks for calling.",
    goodbye: "Thanks for calling. Bye.",
  },
  "hi-IN": {
    greeting: (name: string) => `नमस्ते, आपने ${name} पर फ़ोन किया है। मैं यहाँ की एआई असिस्टेंट हूँ। अभी टीम फ़ोन नहीं उठा पा रही है। बताइए, उनके लिए क्या मैसेज है?`,
    shortcut: "बस कॉल बैक चाहिए तो एक दबाएँ।",
    privateNumber: "आपका नंबर दिख नहीं रहा है, पर आप मैसेज छोड़ सकते हैं।",
    englishMessage: "",
    missed: "ठीक से सुनाई नहीं दिया।",
    saved: "जी, आपका मैसेज नोट कर लिया है।",
    confirm: (digits: string) => `आपके नंबर के आख़िरी चार अंक हैं ${digits}। इसी नंबर पर कॉल बैक चाहिए तो एक दबाएँ। वरना फ़ोन रख सकते हैं।`,
    requested: "ठीक है, टीम को बता दिया है कि आपको वापस फ़ोन करना है। धन्यवाद।",
    unavailable: "इस नंबर पर वापस फ़ोन नहीं हो पाएगा। धन्यवाद।",
    goodbye: "फ़ोन करने के लिए शुक्रिया।",
  },
};
type Locale = keyof typeof dialogue;
const hindiDigits = ["शून्य","एक","दो","तीन","चार","पाँच","छह","सात","आठ","नौ"];

function speak(text: string, locale: Locale) {
  return `<Speak language="${locale}">${escapeXml(text)}</Speak>`;
}

function end(text: string, locale: Locale) {
  return speak(text, locale) + "<Hangup/>";
}

async function readFields(req: Request) {
  if (req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/x-www-form-urlencoded") {
    throw new InputError(415);
  }
  if (Number(req.headers.get("content-length")) > maxFormBytes) throw new InputError(413);
  const reader = req.body?.getReader();
  if (!reader) throw new InputError(400);
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    length += chunk.value.length;
    if (length > maxFormBytes) { await reader.cancel(); throw new InputError(413); }
    chunks.push(chunk.value);
  }
  const fields = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
  const keys = Array.from(fields.keys());
  if (keys.length > 150 || new Set(keys).size !== keys.length || keys.some(key => !/^[\w.-]{1,120}$/.test(key))) {
    throw new InputError(400);
  }
  return fields;
}

function equalSignature(actual: string | null | undefined, expected: string) {
  const value = Buffer.from(actual || "");
  const target = Buffer.from(expected);
  return value.length === target.length && timingSafeEqual(value, target);
}

function verify(req: Request, fields: URLSearchParams, base: string, token: string) {
  const nonce = req.headers.get("X-Vobiz-Signature-V3-Nonce");
  if (!nonce || nonce.length > 256) return false;
  const originSignature = createHmac("sha256", token).update(base + "." + nonce).digest("base64");
  if (!equalSignature(req.headers.get("X-Vobiz-Signature-V3"), originSignature)) return false;
  // Vobiz V3 signs the URL and nonce. V1 separately covers the decoded form values.
  const pairs = Array.from(fields.keys()).sort().map(key => key + "=" + fields.get(key)).join("&");
  const formSignature = createHmac("sha1", token).update(base + pairs).digest("base64");
  return equalSignature(req.headers.get("X-Vobiz-Signature"), formSignature);
}

function carrierNumber(input: string | null) {
  const raw = (input || "").trim();
  return canonicalPhone(raw) || (/^[1-9]\d{10,14}$/.test(raw) ? canonicalPhone("+" + raw) : null);
}

function returnNumber(fields: URLSearchParams, shop: Shop) {
  const caller = carrierNumber(fields.get("From"));
  if (!caller || caller === shop.destination || caller === shop.shopNumber) return null;
  for (const key of ["ForwardedFrom", "Diversion", "DiversionNumber", "RedirectingNumber", "SIPHeader_Diversion"]) {
    for (const number of (fields.get(key) || "").match(/\+?[\d(). -]{7,}/g) || []) {
      if (carrierNumber(number) === caller) return null;
    }
  }
  return caller;
}

function flowTag(config: Config, step: GatherStep, shop: Shop, callId: string, caller: string | null, locale: Locale) {
  // Existing English calls can finish after an upgrade. New Hindi calls bind their language to the same signed action.
  const version = locale === "en-IN" ? "inbound-v1" : "inbound-v1-hi";
  const scope = JSON.stringify([version, step, shop.ownerId, shop.destination, callId]);
  const sign = (value: string) => createHmac("sha256", config.token).update(value).digest("base64url");
  return sign(scope) + "." + sign(JSON.stringify([scope, caller]));
}

function consentPrompt(url: string, caller: string, locale: Locale) {
  const lastFour = Array.from(caller.slice(-4), digit => locale === "hi-IN" ? hindiDigits[Number(digit)] : digit).join(", ");
  const copy = dialogue[locale];
  return `<Gather inputType="dtmf" log="false" numDigits="1" executionTimeout="10" action="${escapeXml(url)}" method="POST">${speak(copy.confirm(lastFour), locale)}</Gather>`
    + end(copy.goodbye, locale);
}

function isStep(parts: string[]) {
  if (parts.length === 1) return parts[0] === "answer" || parts[0] === "hangup";
  return parts.length === 2 && (parts[0] === "need" || parts[0] === "callback") && /^[\w-]{43}\.[\w-]{43}$/.test(parts[1]);
}

export async function handleInboundVoice(req: Request, parts: string[], store: Store, config = inboundVoiceConfig()): Promise<Response> {
  if (!isStep(parts)) return xml("", 404);
  if (!config) return xml("", 503);
  if (req.method !== "POST") return xml("", 405);
  const callbackBase = config.origin + (config.path ?? prefix);
  const base = callbackBase + parts.join("/");
  try {
    const fields = await readFields(req);
    if (!verify(req, fields, base, config.token)) return xml("", 403);
    const callId = fields.get("CallUUID") || "";
    if (!/^[a-z\d][a-z\d_.:-]{0,127}$/i.test(callId)) return xml("", 400);
    const step = parts[0];
    const direction = fields.get("Direction")?.toLowerCase();
    if (direction && direction !== "inbound") return xml("<Hangup/>");
    const destination = carrierNumber(fields.get("To"));
    if (step === "answer" && (!destination || direction !== "inbound")) return xml("<Hangup/>");
    const shop = step === "answer" && destination
      ? await store.getInboundShop(destination, callId)
      : await store.findBoundInboundShop(callId);
    if (!shop) return step === "hangup" ? xml("", 503) : xml(end("This shop is unavailable. Please try again later.", "en-IN"));
    if (fields.has("To") && destination !== shop.destination) return xml("", 403);
    const identity = { ownerId: shop.ownerId, destination: shop.destination, callId };
    if (step === "hangup") {
      await store.saveInboundRequest(identity);
      return xml("");
    }
    let caller = returnNumber(fields, shop);
    let locale: Locale = shop.language === "Hindi" && config.hindiEnabled ? "hi-IN" : "en-IN";
    if (step === "need" || step === "callback") {
      const [scopeTag, phoneTag] = parts[1].split(".");
      // A shop may edit its language while its caller is still speaking.
      const original = (["en-IN", "hi-IN"] as const).find(lang => equalSignature(scopeTag, flowTag(config, step, shop, callId, caller, lang).split(".")[0]));
      if (!original) return xml("", 403);
      locale = original;
      const expectedPhone = flowTag(config, step, shop, callId, caller, locale).split(".")[1];
      if (caller && !equalSignature(phoneTag, expectedPhone)) {
        // A later Gather may omit the diversion field. Keep the original suppression.
        if (!equalSignature(phoneTag, flowTag(config, step, shop, callId, null, locale).split(".")[1])) return xml("", 403);
        caller = null;
      }
    }
    const urlFor = (next: GatherStep) => callbackBase + next + "/" + flowTag(config, next, shop, callId, caller, locale);
    const copy = dialogue[locale];
    const goodbye = end(copy.goodbye, locale);
    const afterMessage = caller ? consentPrompt(urlFor("callback"), caller, locale) : goodbye;
    if (step === "answer") {
      const lines = [copy.greeting(shop.name)];
      if (locale === "en-IN" && shop.language && shop.language !== "English") lines.push(copy.englishMessage);
      lines.push(caller ? copy.shortcut : copy.privateNumber);
      const capture = `<Gather inputType="dtmf speech" log="false" language="${locale}" numDigits="1" speechEndTimeout="3" executionTimeout="20" method="POST" action="${escapeXml(urlFor("need"))}">${speak(lines.join(" "), locale)}</Gather>`;
      return xml(capture + speak(copy.missed, locale) + afterMessage);
    }
    if (step === "need") {
      const inputType = fields.get("InputType")?.toLowerCase();
      const spoken = fields.get("Speech")?.trim();
      const message = (!inputType || inputType === "speech") && spoken?.toUpperCase() !== "NOINPUT" ? spoken : "";
      if (message) {
        await store.saveInboundRequest({ ...identity, need: message });
        return xml(speak(copy.saved, locale) + afterMessage);
      }
      return xml((fields.get("Digits") === "1" ? "" : speak(copy.missed, locale)) + afterMessage);
    }
    const inputType = fields.get("InputType")?.toLowerCase();
    if (caller && (!inputType || inputType === "dtmf") && fields.get("Digits") === "1") {
      const row = await store.saveInboundRequest({ ...identity, caller, callbackRequested: true });
      return xml(end(row.permissionToCall ? copy.requested : copy.unavailable, locale));
    }
    return xml(goodbye);
  } catch (error) {
    if (error instanceof ApiError && error.status === 410) return xml(parts[0] === "hangup" ? "" : "<Hangup/>");
    // A storage failure must be retriable and must never be spoken as a saved note.
    return xml("", error instanceof InputError ? error.status : 503);
  }
}
