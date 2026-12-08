import { createHash, randomBytes, randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { ApiError, field, phoneNumber, record } from "./domain";
import { beginSignupOtp, consumeSignupOtp, issueSignupPhoneProof, recordVerifiedSignup, signupOtpConfigured, signupPhoneProof } from "./signup-otp";
import { sendWhatsAppSignupCode, sendWhatsAppSignupWelcome, whatsAppSignupEnabled, whatsAppWelcomeEnabled } from "../lib-live/whatsapp-provider";
import { changeLocalPassword, hasLocalPassword, localLogin, localLogout, localRegister, localUser, localWorkspace } from "./local";
import { exchangeCode, googleAuthorizeUrl, googleSignInAvailable, recoveryPassword, remoteLogout, remoteMode, remoteSign, remoteUser, remoteWorkspace, requestRecovery, type UserSession } from "./remote";

const accessCookie = "taalpost_access";
const refreshCookie = "taalpost_refresh";
const flowCookie = "taalpost_pkce";
const recoveryCookie = "taalpost_recovery";
const callbackPath = "/api/auth/callback";
const resetPath = "/api/auth/reset";
const signupBrowserCookie="callswins_signup_phone";
const requiresSignupWhatsApp=()=>process.env.CALLSWINS_WHATSAPP_SIGNUP_REQUIRED==="true";
const signupPolicyStart=()=>Date.parse(process.env.CALLSWINS_WHATSAPP_SIGNUP_ENFORCE_AFTER || "");

function allowedHostedAccount(auth:UserSession) {
  if (!requiresSignupWhatsApp() || !auth.user) return true;
  const created=Date.parse(auth.accountCreatedAt || "");
  const policy=signupPolicyStart();
  if (!Number.isFinite(created) || !Number.isFinite(policy)) return false;
  if (created < policy) return true;
  const verified=signupPhoneProof(auth.signupPhoneProof,auth.user.email,Infinity);
  return !!verified && Math.abs(created-verified.at)<10*60_000;
}

function fixtureDemoAvailable() {
  return process.env.TAALPOST_E2E === "1" && !!process.env.TAALPOST_DB_PATH &&
    process.env.TAALPOST_ENABLE_LIVE_CALLS !== "true" && !remoteMode();
}
export function json(value: unknown, status=200) {
  return NextResponse.json(value,{status,headers:{"Cache-Control":"private, no-store", "X-Content-Type-Options":"nosniff"}});
}
export function failed(error:unknown) {
  if (error instanceof ApiError) return json({error:error.message},error.status);
  console.error("Workspace operation failed",error instanceof Error ? error.name : "Unknown error");
  return json({error:"The workspace could not complete this operation. Please try again."},500);
}
export async function body(req: Request) {
  if (req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") throw new ApiError("Send a JSON request.",415);
  const limit = 512000;
  if (Number(req.headers.get("content-length")) > limit) throw new ApiError("Request is too large.",413);
  const reader = req.body?.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  if (reader) for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    length += chunk.value.length;
    if (length > limit) { await reader.cancel(); throw new ApiError("Request is too large.",413); }
    chunks.push(chunk.value);
  }
  try { return record(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")); }
  catch { throw new ApiError("Send a valid JSON object."); }
}
export function sameSite(req:Request) {
  const origin = req.headers.get("origin");
  if (!origin) return;
  if (origin!==requestOrigin(req) && origin!==process.env.TAALPOST_PUBLIC_ORIGIN) throw new ApiError("Request origin is not allowed.",403);
}
function requestOrigin(req:Request) {
  const address=new URL(req.url);
  const host=req.headers.get("host");
  if (host && /^[a-z0-9.\-\[\]:]+$/i.test(host)) return address.protocol+"//"+host.toLowerCase();
  return address.origin;
}
export async function session(req:NextRequest):Promise<UserSession> {
  const access = req.cookies.get(accessCookie)?.value;
  if (remoteMode()) {
    const auth=await remoteUser(access,req.cookies.get(refreshCookie)?.value);
    return allowedHostedAccount(auth) ? auth : {user:null};
  }
  const user = access ? localUser(access) : null;
  if (!user || (!hasLocalPassword(user.id) && !fixtureDemoAvailable())) return {user:null};
  return {user,access};
}
export function cookies(res:NextResponse, req:NextRequest, auth:UserSession, clear=false) {
  const options = cookieOptions(req,"/",clear ? 0 : 30*86400);
  if (auth.access || clear) res.cookies.set(accessCookie,auth.access || "",options);
  if (auth.refresh || clear) res.cookies.set(refreshCookie,auth.refresh || "",options);
  return res;
}
function cookieOptions(req:NextRequest,path:string,maxAge:number) {
  const secure=req.nextUrl.protocol==="https:" || process.env.TAALPOST_PUBLIC_ORIGIN?.startsWith("https://")===true;
  return {httpOnly:true,sameSite:"lax" as const,path,secure,maxAge};
}
function publicOrigin(req:NextRequest) {
  return new URL(process.env.TAALPOST_PUBLIC_ORIGIN || requestOrigin(req)).origin;
}
function workspacePath(value:unknown) {
  return typeof value==="string" && value.length<=1200 && /^\/workspace(?:\/[a-z-]+)?(?:\?[^#\\\r\n]*)?$/.test(value) ? value : "/workspace";
}
function validPassword(value:unknown):string {
  if (typeof value!=="string" || value.length<8 || value.length>128) throw new ApiError("Enter a password between 8 and 128 characters.");
  return value;
}
async function beginFlow(req:NextRequest, action:"google"|"forgot", data:Record<string,unknown>) {
  if (action==="google" && requiresSignupWhatsApp()) throw new ApiError("Use email sign-in while WhatsApp signup verification is enabled.",409);
  if (!remoteMode()) throw new ApiError("This option requires Supabase authentication.",409);
  const verifier=randomBytes(48).toString("base64url");
  const challenge=createHash("sha256").update(verifier).digest("base64url");
  const redirect=new URL(callbackPath,publicOrigin(req)).toString();
  let response:NextResponse;
  if (action==="google") {
    if (!googleSignInAvailable()) throw new ApiError("Google sign-in is not configured.",409);
    response=json({url:googleAuthorizeUrl(redirect,challenge)});
  } else {
    const email=field(data.email,"Email",254).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError("Enter a valid email address.");
    await requestRecovery(email,redirect,challenge);
    response=json({message:"If this account exists, open the recovery email in this browser to choose a new password."});
  }
  const flow = [action,verifier,data.resume===true ? "resume" : workspacePath(data.next)];
  response.cookies.set(flowCookie,Buffer.from(JSON.stringify(flow)).toString("base64url"),cookieOptions(req,callbackPath,3600));
  return response;
}
export async function callback(req:NextRequest) {
  function redirect(path:string) {
    const response=NextResponse.redirect(new URL(path,publicOrigin(req)),{status:303,headers:{"Cache-Control":"no-store","Referrer-Policy":"no-referrer"}});
    response.cookies.set(flowCookie,"",cookieOptions(req,callbackPath,0));
    return response;
  }
  try {
    if (!remoteMode()) return redirect("/login?authError=expired");
    const code=req.nextUrl.searchParams.get("code");
    const encoded=req.cookies.get(flowCookie)?.value;
    if (!code || code.length>1024 || !encoded || encoded.length>3000) return redirect("/login?authError=expired");
    const [action,verifier,next]:unknown[]=JSON.parse(Buffer.from(encoded,"base64url").toString("utf8"));
    if ((action!=="forgot" && action!=="google") || typeof verifier!=="string" || !/^[A-Za-z0-9_-]{64}$/.test(verifier)) return redirect("/login?authError=expired");
    const auth=await exchangeCode(code,verifier);
    if (action==="google") return allowedHostedAccount(auth)
      ? cookies(redirect(next==="resume" ? "/login?oauth=complete" : workspacePath(next)),req,auth)
      : redirect("/login?authError=expired");
    const response=redirect("/login?reset=1");
    response.cookies.set(recoveryCookie,auth.access!,cookieOptions(req,resetPath,600));
    return response;
  } catch { return redirect("/login?authError=expired"); }
}
export async function sign(req:NextRequest,action:string) {
  sameSite(req);
  const data = await body(req);
  if (action==="signup-code" && requiresSignupWhatsApp()) {
    if (!signupOtpConfigured() || !whatsAppSignupEnabled() || (remoteMode() && !Number.isFinite(signupPolicyStart()))) throw new ApiError("WhatsApp verification is temporarily unavailable.",503);
    const email=field(data.email,"Email",254).toLowerCase();
    const phone=phoneNumber(data.phone);
    const browser=req.cookies.get(signupBrowserCookie)?.value || randomBytes(32).toString("base64url");
    const challengeId=await beginSignupOtp(email,phone,async(number,code)=>{
      if ((await sendWhatsAppSignupCode(number,code)).status!=="accepted") throw new ApiError("Could not send the WhatsApp code. Try again shortly.",503);
    },browser);
    const response=json({challengeId,message:"Check WhatsApp for your six-digit code."});
    response.cookies.set(signupBrowserCookie,browser,cookieOptions(req,"/api/auth",15*60));
    return response;
  }
  if (action==="google" || action==="forgot") return beginFlow(req,action,data);
  if (action==="reset") {
    const token=req.cookies.get(recoveryCookie)?.value;
    if (!remoteMode() || !token) throw new ApiError("Request a new recovery link and open it in this browser.",401);
    await recoveryPassword(token,validPassword(data.password));
    const response=json({message:"Password updated. Sign in with your new password."});
    response.cookies.set(recoveryCookie,"",cookieOptions(req,resetPath,0));
    return response;
  }
  if (action==="change-password") {
    if (remoteMode()) throw new ApiError("Use the email recovery flow to change your password.",409);
    const auth=await session(req);
    if (!auth.user || !auth.access) throw new ApiError("Sign in to change your password.",401);
    if (typeof data.currentPassword!=="string" || !data.currentPassword || data.currentPassword.length>128) throw new ApiError("Enter your current password.");
    const access=await changeLocalPassword(auth.user.id,auth.access,data.currentPassword,validPassword(data.password));
    return cookies(json({user:auth.user,message:"Password updated. Your other sessions have been signed out."}),req,{user:auth.user,access});
  }
  if (action === "logout") {
    const token = remoteMode() ? (await session(req)).access : req.cookies.get(accessCookie)?.value;
    if (token) {
      if (remoteMode()) await remoteLogout(token); else localLogout(token);
    }
    return cookies(json({user:null}),req,{user:null},true);
  }
  if (action === "demo" && fixtureDemoAvailable()) {
    const auth = await localRegister(`guest-${randomUUID()}@demo.invalid`,"Demo workspace");
    return cookies(json({user:auth.user}),req,auth);
  }
  if (action !== "signup" && action !== "login") throw new ApiError("Unknown sign-in action.",404);
  const email = field(data.email,"Email",254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError("Enter a valid email address.");
  const password = data.password;
  if (typeof password !== "string" || password.length < (action === "signup" ? 8 : 1) || password.length > 128) throw new ApiError("Enter a password between 8 and 128 characters.");
  const name = action === "signup" ? field(data.name ?? email.split("@")[0],"Display name",100) : "";
  let proofValue:string|undefined;
  if (action==="signup" && requiresSignupWhatsApp()) {
    if (!signupOtpConfigured() || !whatsAppSignupEnabled() || (remoteMode() && !Number.isFinite(signupPolicyStart()))) throw new ApiError("WhatsApp verification is temporarily unavailable.",503);
    const phone=phoneNumber(data.phone);
    const browser=req.cookies.get(signupBrowserCookie)?.value;
    if (!browser || typeof data.challengeId!=="string" || typeof data.otp!=="string" ||
       !consumeSignupOtp(email,phone,data.challengeId,data.otp,browser)) throw new ApiError("Enter the current WhatsApp code for this email and number.",400);
    proofValue=issueSignupPhoneProof(email,phone,data.whatsappWelcome===true);
  }
  let auth:UserSession;
  if (remoteMode()) {
    auth = await remoteSign(action,email,password,name,proofValue);
    if (!allowedHostedAccount(auth)) throw new ApiError("This account needs WhatsApp verification before it can open CallsWins.",403);
    if (auth.user && auth.access) auth.user = (await remoteWorkspace(auth.user,auth.access)).data.profile;
  } else if (action === "login") auth = await localLogin(email,password);
  else auth = await localRegister(email,name,password);
  if (auth.user) {
    const verified=signupPhoneProof(proofValue ?? auth.signupPhoneProof,email);
    if (verified) {
      try {
        if (recordVerifiedSignup(auth.user.id,verified.phone,verified.at,verified.welcome && whatsAppWelcomeEnabled())) await sendWhatsAppSignupWelcome(verified.phone);
      } catch { /* Account creation succeeded even if its optional welcome message could not be sent. */ }
    }
  }
  const response=cookies(json({user:auth.user,...(auth.message ? {message:auth.message} : {})}),req,auth);
  if (proofValue) response.cookies.set(signupBrowserCookie,"",cookieOptions(req,"/api/auth",0));
  return response;
}
export async function current(req:NextRequest) {
  const auth = await session(req);
  try {
    if (auth.user) auth.user = remoteMode() ? (await remoteWorkspace(auth.user,auth.access!)).data.profile : localWorkspace(auth.user.id).profile;
    const hosted=remoteMode();
    const capabilities={google:!requiresSignupWhatsApp() && googleSignInAvailable(),recovery:hosted,passwordChange:!hosted && !!auth.user && hasLocalPassword(auth.user.id),testDemo:fixtureDemoAvailable(),...(requiresSignupWhatsApp() ? {whatsappSignup:true,whatsappWelcome:whatsAppWelcomeEnabled()} : {})};
    return cookies(json({user:auth.user,mode:hosted ? "supabase" : "local",capabilities}),req,auth);
  } catch (error) {
    const res=failed(error);
    return auth.refresh ? cookies(res,req,auth) : res;
  }
}
