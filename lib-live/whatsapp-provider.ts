import { canonicalPhone } from "../lib/phone";

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const numeric = /^\d{5,32}$/;
const templateName = /^[a-z0-9_]{1,512}$/;
const languageCode = /^[a-z]{2,3}(?:_[A-Z]{2})?$/;

export const whatsappSendTimeoutMs = 8_000;

type Category = "utility" | "marketing" | "authentication";
export type WhatsAppSendResult = {status:"accepted"|"failed"|"unknown"|"unavailable";providerId?:string};
export type WhatsAppEnv = Record<string,string|undefined>;
export type WhatsAppTransport = {env?:WhatsAppEnv;send?:typeof fetch};
export type WhatsAppTemplate = {
  name:string; language:string; category?:Category;
} & ({channelId:string;wabaId?:never} | {channelId?:never;wabaId:string});
export type WhatsAppParameter = {type:"text";text:string;parameter_name?:string};
export type WhatsAppComponent =
  | {type:"body";parameters:WhatsAppParameter[]}
  | {type:"button";sub_type:"url";index:"0";parameters:WhatsAppParameter[]};

function credentials(env:WhatsAppEnv) {
  const dedicatedId = env.VOBIZ_WHATSAPP_AUTH_ID?.trim();
  const dedicatedToken = env.VOBIZ_WHATSAPP_AUTH_TOKEN?.trim();
  const authId = dedicatedId || dedicatedToken ? dedicatedId : env.VOBIZ_AUTH_ID?.trim();
  const token = dedicatedId || dedicatedToken ? dedicatedToken : env.VOBIZ_AUTH_TOKEN?.trim();
  return authId && /^[a-z0-9_-]{1,128}$/i.test(authId) && token ? {authId,token} : undefined;
}

export function isConfiguredWhatsAppTemplate(template:WhatsAppTemplate, env:WhatsAppEnv = process.env) {
  const validChannel = template.channelId ? uuid.test(template.channelId) : numeric.test(template.wabaId ?? "");
  return validChannel && templateName.test(template.name) && languageCode.test(template.language) && !!credentials(env);
}

export async function sendWhatsAppTemplate(template:WhatsAppTemplate, phone:string, transport:WhatsAppTransport = {}, components?:WhatsAppComponent[]):Promise<WhatsAppSendResult> {
  const env = transport.env ?? process.env;
  const auth = credentials(env);
  if (!auth || !isConfiguredWhatsAppTemplate(template,env) || typeof phone!=="string" || canonicalPhone(phone)!==phone) return {status:"unavailable"};
  try {
    const response = await (transport.send ?? fetch)(
      "https://api.vobiz.ai/api/v1/Account/"+encodeURIComponent(auth.authId)+"/WhatsApp/Message/",
      {
        method:"POST", headers:{"Content-Type":"application/json","X-Auth-ID":auth.authId,"X-Auth-Token":auth.token},
        cache:"no-store", redirect:"error", signal:AbortSignal.timeout(whatsappSendTimeoutMs),
        body:JSON.stringify({
          ...(template.channelId ? {channel_id:template.channelId} : {waba_id:template.wabaId}), to:phone, type:"template",
          template:{
            name:template.name, language:{code:template.language},
            ...(template.category ? {category:template.category} : {}), ...(components?.length ? {components} : {}),
          },
        }),
      },
    );
    if (!response.ok) {
      // A timeout or provider outage can occur after acceptance. Do not describe it as a rejection.
      return {status:response.status >= 500 || [408,409,425].includes(response.status) ? "unknown" : "failed"};
    }
    const receipt:unknown = await response.json();
    if (typeof receipt!=="object" || receipt===null || !("status" in receipt)) return {status:"unknown"};
    if (receipt.status==="failed") return {status:"failed"};
    if (
      !("id" in receipt) || typeof receipt.id!=="string" || !uuid.test(receipt.id) ||
      typeof receipt.status!=="string" || !["pending","sent","delivered","read"].includes(receipt.status)
    ) return {status:"unknown"};
    return {status:"accepted",providerId:receipt.id};
  } catch { return {status:"unknown"}; }
}

function signupTemplate(purpose:"otp"|"welcome", env:WhatsAppEnv):WhatsAppTemplate {
  return {
    channelId:env.CALLSWINS_WHATSAPP_SIGNUP_CHANNEL_ID?.trim() ?? "",
    name:(purpose==="otp" ? env.CALLSWINS_WHATSAPP_SIGNUP_OTP_TEMPLATE : env.CALLSWINS_WHATSAPP_SIGNUP_WELCOME_TEMPLATE)?.trim() ?? "",
    language:env.CALLSWINS_WHATSAPP_SIGNUP_LANGUAGE?.trim() ?? "",
    category:purpose==="otp" ? "authentication" : "utility",
  };
}

export function whatsAppSignupEnabled(env:WhatsAppEnv = process.env) {
  return isConfiguredWhatsAppTemplate(signupTemplate("otp",env),env);
}

export function whatsAppWelcomeEnabled(env:WhatsAppEnv = process.env) {
  return isConfiguredWhatsAppTemplate(signupTemplate("welcome",env),env);
}

export async function sendWhatsAppSignupCode(phone:string, code:string, transport:WhatsAppTransport = {}) {
  if (typeof code!=="string" || !/^\d{6}$/.test(code)) return {status:"unavailable"} as const;
  const parameter = {type:"text",text:code} as const;
  // Meta's approved COPY_CODE OTP button is addressed as a URL component on send.
  return sendWhatsAppTemplate(signupTemplate("otp",transport.env ?? process.env),phone,transport,[
    {type:"body",parameters:[parameter]},
    {type:"button",sub_type:"url",index:"0",parameters:[parameter]},
  ]);
}

export async function sendWhatsAppSignupWelcome(phone:string, transport:WhatsAppTransport = {}) {
  return sendWhatsAppTemplate(signupTemplate("welcome",transport.env ?? process.env),phone,transport);
}
