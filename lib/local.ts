import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";
import { ApiError, emptyWorkspace, seedDemo } from "./domain";
import type { Profile, Workspace } from "./types";
import { prepareDatabaseFile } from "./database-file";

const derive = promisify(scrypt);
export const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const sessionDays = 30;
let instance: DatabaseSync | undefined;
function db() {
  if (instance) return instance;
  const path = resolve(/* turbopackIgnore: true */ process.env.TAALPOST_DB_PATH || ".taalpost/workspace.sqlite");
  prepareDatabaseFile(path);
  const database = new DatabaseSync(path);
  database.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA busy_timeout=4000;
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, hash TEXT, salt TEXT);
    CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires);
    CREATE TABLE IF NOT EXISTS workspaces (owner TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, secret_hash TEXT NOT NULL UNIQUE, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS login_attempts (identity TEXT PRIMARY KEY, count INTEGER NOT NULL, since INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS inbound_calls (
      call_key TEXT PRIMARY KEY, owner TEXT REFERENCES users(id) ON DELETE SET NULL, destination TEXT NOT NULL
    );
  `);
  instance = database;
  return database;
}
function tx<T>(operation: () => T): T {
  const client = db();
  client.exec("BEGIN IMMEDIATE");
  try {
    const result = operation();
    client.exec("COMMIT");
    return result;
  } catch (error) {
    client.exec("ROLLBACK");
    throw error;
  }
}
function issueSession(id: string) {
  const token = randomBytes(32).toString("base64url");
  db().prepare("DELETE FROM sessions WHERE expires <= ?").run(Date.now());
  db().prepare("INSERT INTO sessions VALUES(?,?,?)").run(digest(token), id, Date.now() + sessionDays * 86400000);
  return token;
}
export async function localRegister(email: string, name: string, password?: string) {
  const salt = password && randomBytes(16).toString("hex");
  const hash = password && salt ? (await derive(password, salt, 64) as Buffer).toString("hex") : null;
  const profile = { id: randomUUID(), email, name };
  const workspace = emptyWorkspace(profile);
  if (!password) seedDemo(workspace);
  return tx(() => {
    if (db().prepare("SELECT 1 FROM users WHERE email = ?").get(email)) throw new ApiError("An account with that email already exists.", 409);
    db().prepare("INSERT INTO users VALUES(?,?,?,?,?)").run(profile.id, email, name, hash, salt || null);
    db().prepare("INSERT INTO workspaces VALUES(?,?,?)").run(profile.id, digest(workspace.leadSecret), JSON.stringify(workspace));
    return { user: profile, access: issueSession(profile.id) };
  });
}
export async function localLogin(email: string, password: string) {
  const now = Date.now();
  const identity = digest(email);
  db().prepare("DELETE FROM login_attempts WHERE since < ?").run(now - 600000);
  db().prepare("INSERT INTO login_attempts VALUES(?,1,?) ON CONFLICT(identity) DO UPDATE SET count=count+1").run(identity, now);
  const attempt = db().prepare("SELECT count FROM login_attempts WHERE identity=?").get(identity);
  if (Number(attempt?.count) > 20) throw new ApiError("Too many sign-in attempts. Try again in ten minutes.", 429);
  const row = db().prepare("SELECT id,email,name,hash,salt FROM users WHERE email=?").get(email);
  const derived = await derive(password, String(row?.salt || "taalpost-login-placeholder"), 64) as Buffer;
  if (!row?.hash || !timingSafeEqual(derived, Buffer.from(String(row.hash), "hex"))) throw new ApiError("Email or password is incorrect.", 401);
  return tx(()=>{
    const unchanged=db().prepare("SELECT 1 FROM users WHERE id=? AND hash=?").get(row.id,row.hash);
    if (!unchanged) throw new ApiError("The account password has changed. Please sign in again.",401);
    db().prepare("DELETE FROM login_attempts WHERE identity=?").run(identity);
    return { user: { id: String(row.id), email, name: String(row.name) }, access: issueSession(String(row.id)) };
  });
}
export function localUser(token: string): Profile | null {
  const row = db().prepare("SELECT u.id,u.email,u.name FROM users u JOIN sessions s ON u.id=s.owner WHERE token=? AND expires>?").get(digest(token), Date.now());
  return row ? { id: String(row.id), email: String(row.email), name: String(row.name) } : null;
}
export function localLogout(token: string) { db().prepare("DELETE FROM sessions WHERE token=?").run(digest(token)); }
export function hasLocalPassword(id:string) {
  return Boolean(db().prepare("SELECT 1 FROM users WHERE id=? AND hash IS NOT NULL").get(id));
}
export function localOwnerEmail(owner: string): string | null {
  const row = db().prepare("SELECT email FROM users WHERE id=? AND hash IS NOT NULL").get(owner);
  return typeof row?.email === "string" ? row.email.toLowerCase() : null;
}
export async function changeLocalPassword(id:string, access:string, current:string, password:string) {
  const row=db().prepare("SELECT salt,hash FROM users WHERE id=?").get(id);
  if (!row?.hash || !row.salt) throw new ApiError("This workspace has no password.",409);
  const supplied=await derive(current,String(row.salt),64) as Buffer;
  if (!timingSafeEqual(supplied,Buffer.from(String(row.hash),"hex"))) throw new ApiError("Current password is incorrect.",400);
  if (current===password) throw new ApiError("Choose a different new password.");
  const salt=randomBytes(16).toString("hex");
  const hashed=(await derive(password,salt,64) as Buffer).toString("hex");
  return tx(()=>{
    if (localUser(access)?.id!==id) throw new ApiError("Sign in again to change your password.",401);
    const updated=db().prepare("UPDATE users SET salt=?,hash=? WHERE id=? AND hash=?").run(salt,hashed,id,row.hash);
    if (!updated.changes) throw new ApiError("Your password has changed. Please sign in again.",409);
    db().prepare("DELETE FROM sessions WHERE owner=?").run(id);
    return issueSession(id);
  });
}
export function localWorkspace(id: string): Workspace {
  const row = db().prepare("SELECT data FROM workspaces WHERE owner=?").get(id);
  if (!row) throw new ApiError("Workspace unavailable.", 404);
  return JSON.parse(String(row.data)) as Workspace;
}
export function localUpdate(id: string, transform: (workspace: Workspace) => void | false) {
  return tx(() => {
    const workspace = localWorkspace(id);
    if (transform(workspace) === false) return workspace;
    db().prepare("UPDATE workspaces SET data=?, secret_hash=? WHERE owner=?").run(JSON.stringify(workspace), digest(workspace.leadSecret), id);
    db().prepare("UPDATE users SET name=? WHERE id=?").run(workspace.profile.name, id);
    return workspace;
  });
}
export function localLeadOwner(secret: string) {
  const row = db().prepare("SELECT owner FROM workspaces WHERE secret_hash=?").get(digest(secret));
  return row ? String(row.owner) : null;
}
export function localInboundReady() {
  db().prepare("SELECT call_key FROM inbound_calls LIMIT 0").all();
}
export function localInboundBinding(callKey:string, initial?:{owner:string;destination:string}) {
  if (initial) {
    db().prepare("INSERT INTO inbound_calls(call_key,owner,destination) VALUES(?,?,?) ON CONFLICT(call_key) DO NOTHING")
      .run(callKey,initial.owner,initial.destination);
  }
  const row=db().prepare("SELECT owner,destination FROM inbound_calls WHERE call_key=?").get(callKey);
  return row ? {owner:row.owner ? String(row.owner) : null,destination:String(row.destination)} : null;
}
