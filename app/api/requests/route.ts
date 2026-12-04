import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { ApiError } from "@/lib/domain";
import { failed, json, sameSite } from "@/lib/http";
import { remoteMode } from "@/lib/remote";
import { prepareDatabaseFile } from "@/lib/database-file";

export const runtime = "nodejs";
const fail = (error: string, status: number) => json({error},status);

export async function POST(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return fail("Use JSON for this request.",415);
  try { sameSite(request); } catch(error) { return failed(error); }
  if (Number(request.headers.get("content-length")) > 16000) return fail("Request is too large.",413);
  let body: Record<string, unknown>;
  try {
    const reader = request.body?.getReader();
    if(!reader) return fail("Missing request.",400);
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    while(true) {
      const chunk = await reader.read();
      if(chunk.done) break;
      bytes += chunk.value.byteLength;
      if(bytes > 16000) { await reader.cancel(); return fail("Request is too large.",413); }
      chunks.push(chunk.value);
    }
    body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if(!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
  } catch { return fail("Invalid request.",400); }
  const field = (key: string) => typeof body[key] === "string" ? body[key].trim() : "";
  const kind = field("kind"), id = field("id");
  if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id) || !["contact","partner"].includes(kind)) return fail("Invalid request details.",400);
  const keys = ["name","business","email","phone","message",...(kind === "partner" ? ["website","location","services","clients","experience","consent"] : ["teamSize","industry","volume"])];
  const fields = Object.fromEntries(keys.map(k=>[k,field(k)]));
  fields.email = fields.email.toLowerCase();
  if(keys.some(k=>!fields[k] || fields[k].length > (k === "message" ? 2000 : 300)) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email) || !/^[+\d ()-]{7,22}$/.test(fields.phone) || fields.phone.replace(/\D/g,"").length < 7 || fields.message.length < 10 || (kind === "partner" && fields.consent !== "yes")) return fail("Check your contact details and complete all fields.",400);
  try {
    if (remoteMode()) {
      const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
      if(!secret || !process.env.SUPABASE_URL) throw new ApiError("The request inbox requires the server-side Supabase key.",503);
      const result = await fetch(new URL("/rest/v1/rpc/taalpost_submit_request",process.env.SUPABASE_URL), {
        method:"POST",
        headers:{apikey:secret, Authorization:"Bearer "+secret, "Content-Type":"application/json"},
        body:JSON.stringify({request_id:id,request_kind:kind,request_fields:fields}),
        redirect:"error",
        signal:AbortSignal.timeout(8000),
      });
      if(!result.ok) throw new Error();
      const status=await result.json();
      if(status === "conflict") return fail("This request ID already has different details.",409);
      if(status === "limited") return fail("Too many requests. Please try again later.",429);
      if(status !== "saved" && status !== "existing") throw new Error();
      return json({id},status === "existing" ? 200 : 201);
    } else {
      const path = process.env.TAALPOST_DB_PATH || resolve(".taalpost", "requests.sqlite");
      prepareDatabaseFile(path);
      const db = new DatabaseSync(path);
      try {
        db.exec(`
          PRAGMA busy_timeout=5000;
          CREATE TABLE IF NOT EXISTS taalpost_requests (id TEXT PRIMARY KEY, kind TEXT NOT NULL, fields TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
          CREATE INDEX IF NOT EXISTS taalpost_requests_date ON taalpost_requests(created_at);
        `);
        db.exec("BEGIN IMMEDIATE");
        const existing=db.prepare("SELECT kind, fields FROM taalpost_requests WHERE id=?").get(id);
        if(existing) {
          db.exec("COMMIT");
          return existing.kind === kind && existing.fields === JSON.stringify(fields) ? json({id}) : fail("This request ID already has different details.",409);
        }
        const limits=db.prepare(`
          SELECT count(*) AS total, count(*) FILTER (WHERE json_extract(fields, '$.email') = ?) AS matching
          FROM taalpost_requests
          WHERE created_at >= datetime('now', '-10 minutes')
        `).get(fields.email);
        if(Number(limits?.matching) >= 5 || Number(limits?.total) >= 100) {
          db.exec("COMMIT");
          return fail("Too many requests. Please try again later.",429);
        }
        db.prepare("INSERT INTO taalpost_requests(id,kind,fields) VALUES(?,?,?)").run(id,kind,JSON.stringify(fields));
        db.exec("COMMIT");
      } finally { db.close(); }
    }
    return json({id},201);
  } catch(error) { return error instanceof ApiError ? failed(error) : fail("The request inbox is unavailable. Your form is ready to retry.",503); }
}
