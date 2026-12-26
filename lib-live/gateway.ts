import { createHash, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { WebSocket, WebSocketServer } from "ws";
import { fetchVobizCharge, readCarrierCharge } from "./carrier-charge";
import { listVobizCallerIds } from "./carrier-numbers";
import { readCallReview } from "./review";
import type { LiveCallReview, LiveCarrierCharge } from "../lib/types";
import { createSpeechProvider, type SpeechProvider } from "./speech";
import { unavailableLookup } from "./voice-turn";
import {
  attachMedia, callbackSignature, callWasRefused, configFromEnv, dispatchCall, equal, hangupResult,
  openStatuses, parseJob, record, RequestError, streamXml, uuid, callLimit,
  type Row, type Turn, type Config, type JobInput, type Status
} from "./gateway-protocol";

async function requestBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const raw of req) {
    const chunk = Buffer.from(raw);
    size += chunk.length;
    if (size > 48_000) throw new RequestError(413, "Body too large.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}
function respond(res: ServerResponse, code: number, value: unknown, xml = false) {
  if (res.destroyed || res.writableEnded) return;
  res.writeHead(code, {"Cache-Control":"no-store","Content-Type":xml ? "application/xml; charset=utf-8" : "application/json; charset=utf-8"});
  res.end(xml ? value : JSON.stringify(value));
}
export function createGateway(config: Config, speech: SpeechProvider, carrierFetch: typeof fetch = fetch) {
  if (config.database !== ":memory:") mkdirSync(dirname(resolve(config.database)), {recursive:true, mode:0o700});
  const db = new DatabaseSync(config.database);
  db.exec("PRAGMA journal_mode=WAL; PRAGMA busy_timeout=4000");
  db.exec(`CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY, request_key TEXT NOT NULL UNIQUE, fingerprint TEXT NOT NULL, input TEXT NOT NULL,
    status TEXT NOT NULL, duration INTEGER NOT NULL DEFAULT 0, transcript TEXT NOT NULL DEFAULT '[]',
    summary TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL, connected INTEGER, carrier TEXT
  ); CREATE INDEX IF NOT EXISTS jobs_pending ON jobs(status,created);
  CREATE TABLE IF NOT EXISTS disconnecting(job_id TEXT PRIMARY KEY, deadline INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS call_reviews(job_id TEXT PRIMARY KEY, review TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS carrier_charges(job_id TEXT PRIMARY KEY, charge TEXT NOT NULL)`);
  const sockets = new Map<string,WebSocket>();
  const websocket = new WebSocketServer({noServer:true, maxPayload:32_768, perMessageDeflate:false});
  const getJob = (id: string) => db.prepare("SELECT * FROM jobs WHERE id=?").get(id) as Row | undefined;
  const reviews=new Map<string,Promise<LiveCallReview>>();
  const chargeLookups=new Map<string,Promise<LiveCarrierCharge | undefined>>();
  const active = (job: Row) => openStatuses.includes(job.status);
  async function chargeFor(job:Row) {
    if (active(job) || !job.carrier || !uuid.test(job.carrier)) return;
    const saved=db.prepare("SELECT charge FROM carrier_charges WHERE job_id=?").get(job.id)?.charge;
    if (typeof saved==="string") return readCarrierCharge(JSON.parse(saved));
    const pending=chargeLookups.get(job.id);
    if (pending) return pending;
    const lookup=(async()=>{
      try {
        const charge=await fetchVobizCharge(config.authId,config.authToken,job.carrier!,carrierFetch);
        if (charge) db.prepare("INSERT OR REPLACE INTO carrier_charges(job_id,charge) VALUES (?,?)").run(job.id,JSON.stringify(charge));
        return charge;
      } catch {return undefined;}
    })();
    chargeLookups.set(job.id,lookup);
    try {return await lookup;} finally {chargeLookups.delete(job.id);}
  }
  function sign(id: string, purpose: string) {
    return callbackSignature(config.token,id,purpose);
  }
  function callback(id: string, purpose: string) { return config.origin + "/carrier/" + id + "/" + purpose + "?cap=" + sign(id,purpose); }
  function authorizedCallback(url: URL) {
    const match = /^\/carrier\/([^/]+)\/(answer|ring|hangup|media)$/.exec(url.pathname);
    if (!match || !uuid.test(match[1]) || !equal(url.searchParams.get("cap") || "", sign(match[1],match[2]))) return null;
    const job = getJob(match[1]);
    return job && {job, purpose:match[2]};
  }
  function finish(id: string, status: Status, summary: string, seconds?: number) {
    const job = getJob(id);
    if (!job || !active(job)) return;
    const duration = seconds ?? (job.connected ? Math.max(0,Math.round((Date.now()-job.connected)/1000)) : 0);
    db.prepare("UPDATE jobs SET status=?,summary=?,duration=? WHERE id=?").run(status,summary,duration,id);
  }
  function expire() {
    // Do not redial a request after a process restart or an ambiguous transport failure.
    const stale = db.prepare("SELECT id FROM jobs WHERE status IN ('queued','ringing','connected') AND created<?").all(Date.now()-(callLimit+180)*1000);
    for (const item of stale) {
      const id = String(item.id);
      finish(id,"failed","Carrier confirmation expired. Check the provider call record before creating another call.");
      sockets.get(id)?.close();
    }
    db.prepare("DELETE FROM disconnecting WHERE deadline<=?").run(Date.now());
  }
  const reaper = setInterval(() => {
    try {expire();} catch {console.error("Unable to update expired gateway calls.");}
  },15_000);
  reaper.unref();
  function addTurn(id: string, turn: Turn) {
    db.prepare("UPDATE jobs SET transcript=json_insert(transcript,'$[#]',json(?)) WHERE id=? AND status='connected'").run(JSON.stringify(turn),id);
  }
  async function dial(id: string, input: JobInput) {
    try {
      const response = await dispatchCall(config,input,id,callback,callLimit,carrierFetch);
      if (response.status >= 400 && response.status < 500) {finish(id,"failed","The carrier rejected the call request."); return;}
      if (!response.ok) throw Error("Unconfirmed dispatch");
      const data = record(await response.json());
      // Bind an explicit call ID or use the CallUUID from the authenticated callback.
      const carrier = data.call_uuid;
      if (typeof carrier === "string" && uuid.test(carrier)) db.prepare("UPDATE jobs SET carrier=COALESCE(carrier,?) WHERE id=?").run(carrier,id);
    } catch {
      db.prepare("UPDATE jobs SET summary=? WHERE id=? AND status='queued'").run("Awaiting carrier confirmation. This request will not be sent again.",id);
    }
  }
  const dispatches = new Set<Promise<void>>();
  async function callerIds() {
    try {return await listVobizCallerIds(config.authId,config.authToken,carrierFetch);}
    catch {throw new RequestError(503,"Vobiz numbers are temporarily unavailable.");}
  }
  async function reviewCall(id:string) {
    const job=getJob(id);
    if (!job) throw new RequestError(404,"Call not found.");
    if (job.status!=="completed") throw new RequestError(409,"Wait for the call to complete before generating notes.");
    const hasProperty=Boolean((JSON.parse(job.input) as JobInput).property);
    const cached=db.prepare("SELECT review FROM call_reviews WHERE job_id=?").get(id)?.review;
    if (typeof cached==="string") {
      const review=readCallReview(JSON.parse(cached));
      if (review && (!hasProperty || review.property)) return review;
    }
    const turns=JSON.parse(job.transcript) as Turn[];
    if (!turns.some(turn=>turn.speaker==="Contact")) throw new RequestError(409,"There is no caller speech to review.");
    const existing=reviews.get(id);
    if (existing) return existing;
    const write=(async()=>{
      try {
        const review=readCallReview(await speech.review?.(turns,hasProperty ? {property:true} : undefined));
        if (!review || (hasProperty && !review.property)) throw new Error();
        db.prepare("INSERT OR REPLACE INTO call_reviews(job_id,review) VALUES (?,?)").run(id,JSON.stringify(review));
        return review;
      } catch {throw new RequestError(503,"Call notes could not be generated. Try again shortly.");}
    })();
    reviews.set(id,write);
    try {return await write;} finally {reviews.delete(id);}
  }
  function verifyJob(key:string,fingerprint:string) {
    const existing=db.prepare("SELECT id,fingerprint FROM jobs WHERE request_key=?").get(key);
    if (!existing) return null;
    if (existing.fingerprint!==fingerprint) throw new RequestError(409,"The request key already belongs to a different call.");
    return String(existing.id);
  }
  async function createJob(key: string, input: JobInput) {
    expire();
    const encoded = JSON.stringify(input);
    const fingerprint = createHash("sha256").update(encoded).digest("hex");
    const accepted=verifyJob(key,fingerprint);
    if (accepted) return accepted;
    const voiceAvailable=!config.enabledLanguages || config.enabledLanguages.includes(input.language);
    const callerAllowed=!voiceAvailable || !input.callerId || input.callerId===config.from || (await callerIds()).includes(input.callerId);
    db.exec("BEGIN IMMEDIATE");
    let id: string;
    try {
      const existing = verifyJob(key,fingerprint);
      if (existing) {
        db.exec("COMMIT");
        return existing;
      }
      if (!voiceAvailable) throw new RequestError(422,"No voice is configured for this language.","voice_unconfigured");
      if (input.followup && !config.runFollowup) throw new RequestError(422,"Configure the live call follow-up connection.","followup_unconfigured");
      if (!callerAllowed) throw new RequestError(422,"Choose an active caller ID on your Vobiz account.","caller_id_unavailable");
      const count = db.prepare("SELECT COUNT(*) AS total FROM jobs WHERE status IN ('queued','ringing','connected') OR id IN (SELECT job_id FROM disconnecting)").get();
      if (Number(count?.total) >= config.maxCalls) throw new RequestError(429,"All call channels are in use.","channels_in_use");
      id = randomUUID();
      db.prepare("INSERT INTO jobs(id,request_key,fingerprint,input,status,created) VALUES(?,?,?,?,'queued',?)").run(id,key,fingerprint,encoded,Date.now());
      db.exec("COMMIT");
    } catch (error) {db.exec("ROLLBACK"); throw error;}
    const pending = dial(id,input).catch(() => console.error("Unable to persist the carrier response."));
    dispatches.add(pending);
    void pending.finally(() => dispatches.delete(pending));
    return id;
  }
  async function handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url || "/", "http://localhost");
    if (req.method==="GET" && url.pathname==="/health") return respond(res,200,{ok:true});
    if (url.pathname === "/caller-ids" || url.pathname === "/jobs" || url.pathname.startsWith("/jobs/")) {
      if (!equal(req.headers.authorization || "", "Bearer " + config.token)) throw new RequestError(401,"Unauthorized.");
      if (req.method === "GET" && url.pathname === "/caller-ids") {
        const numbers=await callerIds();
        return respond(res,200,{callerIds:numbers,defaultCallerId:numbers.includes(config.from) ? config.from : undefined});
      }
      if (req.method === "POST" && ["/jobs","/jobs/property","/jobs/shop","/jobs/actions"].includes(url.pathname)) {
        const key = req.headers["idempotency-key"];
        if (typeof key !== "string" || !uuid.test(key)) throw new RequestError(400,"A UUID Idempotency-Key is required.");
        let data: unknown;
        try {data=JSON.parse(await requestBody(req));} catch(error) {if(error instanceof RequestError) throw error; throw new RequestError(400,"Invalid JSON.");}
        const input = parseJob(data);
        const actionJob=url.pathname==="/jobs/actions";
        if (!input || Boolean(input.followup)!==actionJob || (!actionJob &&
            (Boolean(input.property)!==(url.pathname==="/jobs/property") || Boolean(input.shop)!==(url.pathname==="/jobs/shop")))) {
          throw new RequestError(422,"Invalid destination, agent, brief or business facts.");
        }
        return respond(res,202,{id:await createJob(key.toLowerCase(),input)});
      }
      const reviewRoute=/^\/jobs\/([^/]+)\/review$/.exec(url.pathname);
      if (req.method==="POST" && reviewRoute && uuid.test(reviewRoute[1])) {
        return respond(res,200,{review:await reviewCall(reviewRoute[1])});
      }
      const id = url.pathname.slice(6);
      if (req.method === "GET" && uuid.test(id)) {
        expire();
        const job = getJob(id);
        if (!job) throw new RequestError(404,"Call not found.");
        return respond(res,200,{id,status:job.status,duration:job.status==="connected" && job.connected ? Math.floor((Date.now()-job.connected)/1000) : job.duration,transcript:JSON.parse(job.transcript),summary:job.summary || undefined,carrierCharge:await chargeFor(job)});
      }
    }
    const route = authorizedCallback(url);
    if (req.method !== "POST" || !route || route.purpose === "media") throw new RequestError(404,"Not found.");
    const {job,purpose} = route;
    const raw = await requestBody(req);
    let payload: Record<string,unknown>;
    try {payload=req.headers["content-type"]?.startsWith("application/json") ? record(JSON.parse(raw || "{}")) : Object.fromEntries(new URLSearchParams(raw));}
    catch {throw new RequestError(400,"Invalid carrier callback.");}
    const carrier = payload.CallUUID;
    const latest = getJob(job.id)!;
    if (typeof carrier !== "string" || !uuid.test(carrier) || (latest.carrier && latest.carrier !== carrier)) throw new RequestError(403,"Unexpected call.");
    db.prepare("UPDATE jobs SET carrier=COALESCE(carrier,?) WHERE id=?").run(carrier,job.id);
    if (purpose === "ring") {
      db.prepare("UPDATE jobs SET status='ringing',summary='' WHERE id=? AND status='queued'").run(job.id);
    } else if (purpose === "answer") {
      if (!active(latest) || callWasRefused(latest)) return respond(res,200,"<Response><Hangup/></Response>",true);
      db.prepare("UPDATE jobs SET status='connected',connected=COALESCE(connected,?),summary='' WHERE id=?").run(Date.now(),job.id);
      const media = callback(job.id,"media").replace(/^https:/,"wss:");
      return respond(res,200,streamXml(media,callLimit),true);
    } else {
      const {status,seconds,connectedSeconds}=hangupResult(payload,latest.connected);
      finish(job.id,status,"Carrier reported " + status + ".",connectedSeconds);
      if (seconds!==undefined && latest.status==="failed") db.prepare("UPDATE jobs SET duration=? WHERE id=? AND id IN (SELECT job_id FROM disconnecting)").run(seconds,job.id);
      db.prepare("DELETE FROM disconnecting WHERE job_id=?").run(job.id);
      sockets.get(job.id)?.close();
    }
    respond(res,200,{received:true});
  }
  const server = createServer({requestTimeout:15_000, headersTimeout:10_000}, (req,res) => {
    void handle(req,res).catch((error:unknown) => {
      if (error instanceof RequestError) return respond(res,error.status,{error:error.message,reason:error.reason});
      respond(res,500,{error:"Gateway request failed."});
    });
  });
  server.on("upgrade",(req,socket,head) => {
    let route: ReturnType<typeof authorizedCallback> = null;
    try {route=authorizedCallback(new URL(req.url || "/","http://localhost"));} catch {/* Invalid URL. */}
    if (!route || route.purpose!=="media" || route.job.status!=="connected" || sockets.has(route.job.id) || callWasRefused(route.job)) {socket.destroy(); return;}
    const job = route.job;
    websocket.handleUpgrade(req,socket,head,ws => {
      sockets.set(job.id,ws);
      const product=(JSON.parse(job.input) as JobInput).product;
      attachMedia(ws,job,speech,turn=>addTurn(job.id,turn),() => {
        if (!active(getJob(job.id)!)) return;
        // Media failure terminates the XML stream before the carrier confirms it released the line.
        db.prepare("INSERT OR REPLACE INTO disconnecting(job_id,deadline) VALUES(?,?)").run(job.id,Date.now()+(callLimit+60)*1000);
        finish(job.id,"failed","The audio or speech service failed.");
      },config.runFollowup,config.enabledLanguages,undefined,undefined,product ? unavailableLookup(product) : undefined);
      ws.once("close",() => {sockets.delete(job.id);});
    });
  });
  return {
    server,
    async close() {
      clearInterval(reaper);
      for (const ws of sockets.values()) ws.terminate();
      await new Promise<void>(done => server.close(() => done()));
      await Promise.allSettled([...dispatches,...reviews.values(),...chargeLookups.values()]);
      websocket.close(); db.close();
    },
  };
}

if (process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const gateway=createGateway(configFromEnv(),createSpeechProvider());
    const port=Number(process.env.TAALPOST_GATEWAY_PORT || 8090);
    gateway.server.listen(port,process.env.TAALPOST_GATEWAY_HOST || "127.0.0.1");
    process.once("SIGTERM",() => void gateway.close());
    process.once("SIGINT",() => void gateway.close());
  } catch (error) {console.error(error instanceof Error ? error.message : "Gateway configuration failed"); process.exitCode=1;}
}
