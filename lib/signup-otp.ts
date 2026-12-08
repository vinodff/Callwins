import {createHmac,randomBytes,randomInt,timingSafeEqual} from "node:crypto";
import {resolve} from "node:path";
import {DatabaseSync} from "node:sqlite";
import {prepareDatabaseFile} from "./database-file";
import {ApiError} from "./domain";
import {canonicalPhone} from "./phone";

const lifetime=8*60_000;
const rateWindow=10*60_000;
const resendDelay=45_000;
const attemptLimit=5;
let instance:DatabaseSync|undefined;

function secret() {
  const key=process.env.CALLSWINS_SIGNUP_OTP_SECRET;
  return key && key.length>=32 ? key : undefined;
}

export function signupOtpConfigured() {
  return !!secret();
}

function proof(key:string,scope:string,values:string[]) {
  return createHmac("sha256",key).update(JSON.stringify([scope,...values])).digest("hex");
}

function identity(email:string,phone:string,session?:string) {
  if (typeof email!=="string" || email.length>254 || typeof phone!=="string" || phone.length>35 ||
    (session!==undefined && (typeof session!=="string" || !/^[a-zA-Z0-9_-]{16,128}$/.test(session)))) return;
  const address=email.trim().toLowerCase();
  const number=canonicalPhone(phone);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) || !number) return;
  return {email:address,phone:number,session:session ?? ""};
}

function database() {
  if (instance) return instance;
  const path=resolve(/* turbopackIgnore: true */ process.env.CALLSWINS_SIGNUP_OTP_DB || ".taalpost/signup-otp.sqlite");
  prepareDatabaseFile(path);
  const db=new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA busy_timeout=4000;
    CREATE TABLE IF NOT EXISTS signup_otp (
      id TEXT PRIMARY KEY, email TEXT NOT NULL, phone TEXT NOT NULL, session TEXT NOT NULL,
      code TEXT, expires INTEGER NOT NULL, issued INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0, ready INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS signup_otp_issued ON signup_otp(issued);
    CREATE INDEX IF NOT EXISTS signup_otp_email ON signup_otp(email,issued);
    CREATE INDEX IF NOT EXISTS signup_otp_phone ON signup_otp(phone,issued);
    CREATE INDEX IF NOT EXISTS signup_otp_session ON signup_otp(session,issued);
    CREATE TABLE IF NOT EXISTS signup_whatsapp_verified (
      owner TEXT PRIMARY KEY, phone_hash TEXT NOT NULL, verified_at INTEGER NOT NULL, welcome_claimed INTEGER NOT NULL DEFAULT 0
    );
  `);
  instance=db;
  return db;
}

export function issueSignupPhoneProof(email:string,phone:string,welcome:boolean) {
  const key=secret();
  if (!key) throw new ApiError("WhatsApp verification is temporarily unavailable.",503);
  const value=Buffer.from(JSON.stringify([email,phone,welcome,Date.now()])).toString("base64url");
  return value+"."+proof(key,"signup-phone",[value]);
}

export function signupPhoneProof(value:unknown,email:string,expiration=7*24*60*60_000) {
  const key=secret();
  if (!key || typeof value!=="string" || value.length>1024 || !/^[\w-]+\.[a-f0-9]{64}$/.test(value)) return;
  const [data,signature]=value.split(".");
  if (!timingSafeEqual(Buffer.from(signature),Buffer.from(proof(key,"signup-phone",[data])))) return;
  try {
    const [bound,phone,welcome,at]:unknown[]=JSON.parse(Buffer.from(data,"base64url").toString("utf8"));
    if (bound===email && typeof phone==="string" && canonicalPhone(phone)===phone && typeof at==="number" &&
       Number.isFinite(at) && at<=Date.now() && Date.now()-at<expiration) return {phone,welcome:welcome===true,at};
  } catch { /* Ignore invalid or expired signup proof. */ }
}

export function recordVerifiedSignup(owner:string,phone:string,verifiedAt:number,welcome:boolean) {
  const key=secret();
  if (!key) return false;
  return transact(db=>{
    db.prepare("INSERT OR IGNORE INTO signup_whatsapp_verified(owner,phone_hash,verified_at) VALUES(?,?,?)").run(owner,proof(key,"phone",[phone]),verifiedAt);
    return welcome && !!db.prepare("UPDATE signup_whatsapp_verified SET welcome_claimed=1 WHERE owner=? AND phone_hash=? AND welcome_claimed=0").run(owner,proof(key,"phone",[phone])).changes;
  });
}

function transact<T>(work:(db:DatabaseSync)=>T) {
  const db=database();
  db.exec("BEGIN IMMEDIATE");
  try {
    const result=work(db);
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

type SignupOtpIdentity=NonNullable<ReturnType<typeof identity>>;
function identityProofs(key:string,current:SignupOtpIdentity) {
  return [proof(key,"email",[current.email]),proof(key,"phone",[current.phone]),
    proof(key,"session",[current.session])] as const;
}

export async function beginSignupOtp(
  email:string,phone:string,sendCode:(phone:string,code:string)=>Promise<unknown>,session?:string,
) {
  const key=secret();
  if (!key) throw new ApiError("WhatsApp verification is temporarily unavailable.",503);
  const current=identity(email,phone,session);
  if (!current) throw new ApiError("Enter a valid email and WhatsApp number.");
  const [emailKey,phoneKey,sessionKey]=identityProofs(key,current);
  const id=randomBytes(24).toString("base64url");
  const idKey=proof(key,"challenge",[id]);
  const code=randomInt(1_000_000).toString().padStart(6,"0");
  const codeKey=proof(key,"code",[id,emailKey,phoneKey,sessionKey,code]);
  const now=Date.now();

  transact(db=>{
    db.prepare("DELETE FROM signup_otp WHERE issued <= ?").run(now-rateWindow);
    const recent=db.prepare("SELECT count(*) AS n FROM signup_otp WHERE issued > ?").get(now-rateWindow);
    const tries=db.prepare(`SELECT
      sum(CASE WHEN phone=? THEN 1 ELSE 0 END) AS phone_count,
      sum(CASE WHEN email=? THEN 1 ELSE 0 END) AS email_count,
      sum(CASE WHEN session=? THEN 1 ELSE 0 END) AS session_count,
      sum(CASE WHEN phone=? AND issued>? THEN 1 ELSE 0 END) AS phone_recent
      FROM signup_otp WHERE issued > ?`).get(phoneKey,emailKey,sessionKey,phoneKey,now-resendDelay,now-rateWindow);
    if (Number(recent?.n)>=60 || Number(tries?.phone_count)>=3 || Number(tries?.email_count)>=3 ||
        (current.session && Number(tries?.session_count)>=4) || Number(tries?.phone_recent)>0) {
      throw new ApiError("Wait before requesting another WhatsApp code.",429);
    }
    // Keep issuance for rate limits while invalidating earlier codes for this same signup.
    db.prepare("UPDATE signup_otp SET code=NULL,ready=0 WHERE email=? AND phone=? AND session=?").run(emailKey,phoneKey,sessionKey);
    db.prepare(`INSERT INTO signup_otp(id,email,phone,session,code,expires,issued)
      VALUES(?,?,?,?,?,?,?)`).run(idKey,emailKey,phoneKey,sessionKey,codeKey,now+lifetime,now);
  });

  try {
    await sendCode(current.phone,code);
    const saved=database().prepare("UPDATE signup_otp SET ready=1 WHERE id=? AND code IS NOT NULL AND expires>?").run(idKey,Date.now());
    if (saved.changes!==1) throw new Error("Signup challenge expired.");
    return id;
  } catch {
    database().prepare("UPDATE signup_otp SET code=NULL,ready=0 WHERE id=?").run(idKey);
    throw new ApiError("We couldn’t confirm that your WhatsApp code was sent. Wait before requesting another code.",503);
  }
}

export function consumeSignupOtp(email:string,phone:string,id:string,code:string,session?:string) {
  const current=identity(email,phone,session);
  const key=secret();
  if (!current || !key || typeof id!=="string" || !/^[a-zA-Z0-9_-]{32}$/.test(id) ||
      typeof code!=="string" || !/^\d{6}$/.test(code)) return false;
  const [emailKey,phoneKey,sessionKey]=identityProofs(key,current);
  const idKey=proof(key,"challenge",[id]);
  const incoming=Buffer.from(proof(key,"code",[id,emailKey,phoneKey,sessionKey,code]),"hex");
  return transact(db=>{
    const row=db.prepare(`SELECT code,attempts FROM signup_otp WHERE id=? AND email=? AND phone=? AND session=?
      AND ready=1 AND code IS NOT NULL AND expires>? AND attempts<?`).get(
      idKey,emailKey,phoneKey,sessionKey,Date.now(),attemptLimit);
    if (typeof row?.code!=="string") return false;
    const stored=Buffer.from(row.code,"hex");
    const valid=stored.length===incoming.length && timingSafeEqual(stored,incoming);
    if (valid || Number(row.attempts)+1>=attemptLimit) {
      db.prepare("UPDATE signup_otp SET code=NULL,ready=0 WHERE id=?").run(idKey);
    } else db.prepare("UPDATE signup_otp SET attempts=attempts+1 WHERE id=?").run(idKey);
    return valid;
  });
}
