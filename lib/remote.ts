import { createHash } from "node:crypto";
import { ApiError, emptyWorkspace } from "./domain";
import type { Profile, Workspace } from "./types";

const url = () => (process.env.SUPABASE_URL || "").replace(/\/$/, "");
const publicKey = () => process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || "";
function adminKey(): string {
  const key=process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (key) return key;
  try {
    const defaultKey:unknown=JSON.parse(process.env.SUPABASE_SECRET_KEYS || "{}").default;
    return typeof defaultKey==="string" ? defaultKey : "";
  } catch { return ""; }
}
export function remoteMode() {
  if (url() && publicKey()) return true;
  if (url() || publicKey() || adminKey()) throw new ApiError("Supabase configuration is incomplete.", 503);
  return false;
}
export function remoteAdminAvailable() { return Boolean(adminKey()); }

function adminCredentials() {
  const key = adminKey();
  if (!key) throw new ApiError("The server-side Supabase secret key is missing.", 503);
  // Supabase converts opaque secret keys from the apikey header. Legacy keys are JWTs.
  const access = key.startsWith("sb_secret_") ? undefined : key;
  return {key, access};
}
type RemoteUser = { id: string; email?: string; email_confirmed_at?: string | null; created_at?:string; user_metadata?: { name?: string; signup_whatsapp_proof?: string }; is_anonymous?: boolean };
type SessionResponse = { access_token?: string; refresh_token?: string; user?: RemoteUser };
export type UserSession = { user: Profile | null; access?: string; refresh?: string; message?: string; verifiedEmail?:boolean; signupPhoneProof?:string; accountCreatedAt?:string };
function signupMetadata(user:RemoteUser) {
  // This is internal session data. Account endpoints expose only the public profile.
  return {...(user.created_at ? {accountCreatedAt:user.created_at} : {}),
    ...(confirmedAccount(user) && user.user_metadata?.signup_whatsapp_proof ? {signupPhoneProof:user.user_metadata.signup_whatsapp_proof} : {})};
}
function confirmedAccount(user:RemoteUser) {
  return user.is_anonymous!==true && !!user.email && !!user.email_confirmed_at && Number.isFinite(Date.parse(user.email_confirmed_at));
}
function profile(user: RemoteUser): Profile {
  return { id: user.id, email: user.email || "", name: user.user_metadata?.name || user.email?.split("@")[0] || "CallWins account" };
}
async function request(path: string, method: string, access?: string, data?: unknown, extra?: Record<string,string>, key = publicKey()): Promise<Response> {
  try {
    return await fetch(url() + path, { method, headers: { apikey: key, ...(access ? { Authorization: "Bearer " + access } : {}), "Content-Type": "application/json", ...extra }, body: data === undefined ? undefined : JSON.stringify(data), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10000) });
  } catch { throw new ApiError("Supabase is unavailable. Please try again.", 503); }
}
export function remoteAdminRequest(path: string, method: string, data?: unknown, returnRows=false) {
  const {key, access} = adminCredentials();
  return request(path, method, access, data, returnRows ? {Prefer:"return=representation"} : undefined, key);
}
export async function remoteOwnerEmail(owner: string): Promise<string | null> {
  const response = await remoteAdminRequest("/auth/v1/admin/users/" + encodeURIComponent(owner), "GET");
  if (response.status === 404) return null;
  if (!response.ok) throw new ApiError("Could not verify the shop owner’s email address.", 503);
  const user: RemoteUser = await response.json();
  return user.id === owner && confirmedAccount(user) ? user.email!.toLowerCase() : null;
}
export async function remoteSign(action: "login" | "signup", email: string, password: string, name: string, signupPhoneProof?:string): Promise<UserSession> {
  const res = action === "login" ? await request("/auth/v1/token?grant_type=password", "POST", undefined, {email,password}) :
    await request("/auth/v1/signup", "POST", undefined, {email,password,data:{name,...(signupPhoneProof ? {signup_whatsapp_proof:signupPhoneProof} : {})}});
  if (!res.ok) {
    if (res.status === 429) throw new ApiError("Too many attempts. Please try again later.", 429);
    if (res.status >= 500) throw new ApiError("Authentication is temporarily unavailable.", 503);
    throw new ApiError(action === "login" ? "Check your email, password and email verification." : "Supabase could not register this account. Check the email and password requirements.", 400);
  }
  const result: SessionResponse = await res.json();
  if (result.user?.is_anonymous === true) return {user:null};
  // Supabase answers a repeat sign-up like a new one, so the notice covers both cases without revealing which.
  if (!result.access_token || !result.user) return { user:null, message:"If this email is new, check your inbox to confirm your account. Already have an account? Sign in instead." };
  return { user: profile(result.user), access: result.access_token, refresh: result.refresh_token, ...signupMetadata(result.user) };
}
export async function remoteUser(access?: string, refresh?: string): Promise<UserSession> {
  if (access) {
    const res = await request("/auth/v1/user", "GET", access);
    if (res.ok) {
      const account=await res.json() as RemoteUser;
      if (account.is_anonymous === true) return {user:null};
      return {user:profile(account),access,verifiedEmail:confirmedAccount(account),...signupMetadata(account)};
    }
    if (![401,403].includes(res.status)) throw new ApiError("Could not verify the session.", 503);
  }
  if (!refresh) return {user:null};
  const res = await request("/auth/v1/token?grant_type=refresh_token", "POST", undefined, {refresh_token:refresh});
  if (!res.ok) {
    if ([400,401,403].includes(res.status)) return {user:null};
    throw new ApiError("Could not renew the session.",503);
  }
  const result: SessionResponse = await res.json();
  if (!result.user || result.user.is_anonymous === true || !result.access_token) return {user:null};
  return { user:profile(result.user), access:result.access_token, refresh:result.refresh_token, verifiedEmail:confirmedAccount(result.user), ...signupMetadata(result.user) };
}
export async function remoteLogout(access: string) {
  const res = await request("/auth/v1/logout?scope=local", "POST", access);
  if (!res.ok && ![401,403].includes(res.status)) throw new ApiError("Sign-out failed. Please retry.", 503);
}
export function googleSignInAvailable() { return remoteMode() && process.env.TAALPOST_GOOGLE_SIGN_IN === "true"; }
export function googleAuthorizeUrl(redirect:string, challenge:string) {
  const authorize = new URL(url()+"/auth/v1/authorize");
  authorize.search = new URLSearchParams({provider:"google",redirect_to:redirect,code_challenge:challenge,code_challenge_method:"s256"}).toString();
  return authorize.toString();
}
export async function requestRecovery(email:string, redirect:string, challenge:string) {
  const res = await request("/auth/v1/recover?redirect_to="+encodeURIComponent(redirect),"POST",undefined,{email,code_challenge:challenge,code_challenge_method:"s256"});
  if (res.status===429) throw new ApiError("Too many recovery requests. Please try again later.",429);
  if (!res.ok) throw new ApiError("Password recovery is currently unavailable.",503);
}
export async function exchangeCode(code:string, verifier:string):Promise<UserSession> {
  const res=await request("/auth/v1/token?grant_type=pkce","POST",undefined,{auth_code:code,code_verifier:verifier});
  if (!res.ok) throw new ApiError("The authentication link has expired. Please start again.",400);
  const result:SessionResponse=await res.json();
  if (!result.access_token || !result.user) throw new ApiError("Supabase returned an incomplete session.",503);
  if (result.user.is_anonymous === true) throw new ApiError("Sign in with a CallWins account.",401);
  return {user:profile(result.user),access:result.access_token,refresh:result.refresh_token,verifiedEmail:confirmedAccount(result.user),...signupMetadata(result.user)};
}
export async function recoveryPassword(access:string,password:string) {
  const res=await request("/auth/v1/user","PUT",access,{password});
  if (res.status===401 || res.status===403) throw new ApiError("This recovery session expired. Request another link.",401);
  if (!res.ok) throw new ApiError(res.status>=500 ? "Password update is temporarily unavailable." : "Choose a different password that meets your account requirements.",res.status>=500 ? 503:400);
}
type Row = {data:Workspace; revision:number};
const secretHash = (value:string) => createHash("sha256").update(value).digest("hex");
async function read(id:string, access?:string, key?:string): Promise<Row | undefined> {
  const res = await request("/rest/v1/workspaces?select=data,revision&owner=eq." + encodeURIComponent(id), "GET", access, undefined, undefined, key);
  if (!res.ok) throw new ApiError("Could not load your workspace. Check the Supabase migration and connection.", 503);
  return (await res.json() as Row[])[0];
}
export async function remoteWorkspace(user: Profile, access:string): Promise<Row> {
  async function readWithIdentity() {
    const row=await read(user.id,access);
    if (row) row.data.profile={...row.data.profile,id:user.id,email:user.email};
    return row;
  }
  const row = await readWithIdentity();
  if (row) return row;
  const data = emptyWorkspace(user);
  const res = await request("/rest/v1/workspaces", "POST", access, {owner:user.id, data, revision:0, secret_hash:secretHash(data.leadSecret)});
  if (res.ok) return {data,revision:0};
  if (res.status === 409) {
    const existing = await readWithIdentity();
    if (existing) return existing;
  }
  throw new ApiError("Could not initialize your workspace. Apply the supplied database migration.", 503);
}
async function updateWorkspace(id:string, transform:(state:Workspace)=>void | false, load:()=>Promise<Row|undefined>, access?:string, key?:string) {
  for (let tries=0;tries<5;tries++) {
    const row = await load();
    if (!row) throw new ApiError("Workspace unavailable.",404);
    if (transform(row.data) === false) return row.data;
    const res = await request("/rest/v1/workspaces?select=revision&owner=eq."+encodeURIComponent(id)+"&revision=eq."+row.revision, "PATCH", access,
      {data:row.data,revision:row.revision+1,secret_hash:secretHash(row.data.leadSecret)}, {Prefer:"return=representation"}, key);
    if (!res.ok) throw new ApiError("Could not save your workspace. Retry this operation.",503);
    if ((await res.json() as Row[]).length) return row.data;
  }
  throw new ApiError("Another workspace change is in progress. Retry this operation.",409);
}
export function remoteUpdate(id:string, access:string, transform:(state:Workspace)=>void | false, user:Profile) {
  return updateWorkspace(id,transform,()=>remoteWorkspace(user,access),access);
}
export function remoteAdminUpdate(id:string, transform:(state:Workspace)=>void | false) {
  const {key, access} = adminCredentials();
  return updateWorkspace(id,transform,()=>read(id,access,key),access,key);
}
export async function remoteLeadOwner(secret:string) {
  const res = await remoteAdminRequest("/rest/v1/workspaces?select=owner&secret_hash=eq."+secretHash(secret),"GET");
  if (!res.ok) throw new ApiError("Lead intake is unavailable.",503);
  const owner = (await res.json() as {owner:string}[])[0]?.owner;
  if (!owner) throw new ApiError("Invalid intake credentials.",401);
  return owner;
}
export async function remoteLead(secret:string,transform:(state:Workspace)=>void) {
  return remoteAdminUpdate(await remoteLeadOwner(secret),transform);
}
