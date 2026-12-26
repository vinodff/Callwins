import { createHmac, timingSafeEqual } from "node:crypto";

export type ActionFlags = { whatsapp:boolean; visits:boolean };
export type ActionGrant = ActionFlags & {convoLink?:string;owner:string; call:string; expires:number; phone:string; agentId:string; project:string|null};

export function actionKey() {
  const token=process.env.TAALPOST_TELEPHONY_TOKEN;
  return token && token.length>=32 ? token : null;
}

export function validActionAuthorization(value:string|null) {
  const key=actionKey();
  if (!key || !value || value.length>1024) return false;
  const actual=Buffer.from(value), expected=Buffer.from("Bearer "+key);
  return actual.length===expected.length && timingSafeEqual(actual,expected);
}

export function signAction(scope:string,payload:object) {
  const key=actionKey();
  if (!key) throw new Error("Calling actions require a server key.");
  const value=Buffer.from(JSON.stringify(payload)).toString("base64url");
  return value+"."+createHmac("sha256",key).update(scope+"."+value).digest("base64url");
}

export function readAction(scope:string,value:unknown):unknown {
  if (typeof value!=="string" || value.length>4096 || !/^[\w-]+\.[\w-]{43}$/.test(value)) return null;
  const key=actionKey();
  if (!key) return null;
  const [body,signature]=value.split(".");
  const actual=Buffer.from(signature), expected=Buffer.from(createHmac("sha256",key).update(scope+"."+body).digest("base64url"));
  if (!timingSafeEqual(actual,expected)) return null;
  try {return JSON.parse(Buffer.from(body,"base64url").toString("utf8"));} catch {return null;}
}
