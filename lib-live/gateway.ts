import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { WebSocket, WebSocketServer } from "ws";
import { readPropertyProject } from "../lib/property-data";
import { readShopFacts } from "../lib/shop-facts";
import { languages, type Language, type LiveCallReview, type LiveCarrierCharge, type PropertyProject, type ShopFacts } from "../lib/types";
import { fetchVobizCharge, readCarrierCharge } from "./carrier-charge";
import { listVobizCallerIds } from "./carrier-numbers";
import { callbackRunner, createCallFollowupDialogue, readCallFollowupGrant, type CallFollowupGrant, type RunCallFollowup } from "./call-followup";
import { languageSwitchLine, openingLine, readCallLanguageRequest, refusalGoodbye, repeatLine, unheardGoodbye } from "./conversation-style";
import { readCallReview } from "./review";
import { shopOpeningLine } from "./shop-dialogue";
import { createSpeechProvider, type SpeechProvider } from "./speech";

type Status = "queued" | "ringing" | "connected" | "completed" | "failed" | "no-answer" | "busy";
type Turn = { speaker: "Agent" | "Contact"; text: string };
interface JobInput { phone: string; contactName: string; agentId: string; language: Language; brief: string; callerId?: string; property?: PropertyProject; shop?: ShopFacts; followup?:CallFollowupGrant }
interface Row { id: string; fingerprint: string; input: string; status: Status; duration: number; transcript: string; summary: string; created: number; connected: number | null; carrier: string | null }
interface Config { token: string; origin: string; authId: string; authToken: string; from: string; database: string; maxCalls: number; enabledLanguages?: Language[]; runFollowup?:RunCallFollowup }

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const phone = /^\+[1-9]\d{6,14}$/;
const callLimit = 600;
const openStatuses: Status[] = ["queued", "ringing", "connected"];

function callWasRefused(job:Row) {
  const {language}=JSON.parse(job.input) as JobInput;
  const turns=JSON.parse(job.transcript) as Turn[];
  const lastCaller=turns.findLast(turn=>turn.speaker==="Contact");
  return !!lastCaller && !!refusalGoodbye(language,lastCaller.text);
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string,unknown> : {};
}
function equal(left: string, right: string) {
  return timingSafeEqual(createHash("sha256").update(left).digest(), createHash("sha256").update(right).digest());
}
function configFromEnv(): Config {
  function required(key: string) {
    const value = process.env[key]?.trim();
    if (!value) throw Error("Missing " + key);
    return value;
  }
  const publicUrl = new URL(required("TAALPOST_GATEWAY_PUBLIC_URL"));
  if (publicUrl.protocol !== "https:" || publicUrl.username || publicUrl.password || publicUrl.pathname !== "/" || publicUrl.search || publicUrl.hash) throw Error("TAALPOST_GATEWAY_PUBLIC_URL must be an HTTPS origin");
  const token = required("TAALPOST_TELEPHONY_TOKEN");
  const from = required("VOBIZ_FROM_NUMBER");
  const maxCalls = Number(process.env.TAALPOST_GATEWAY_MAX_CALLS || 1);
  required("SARVAM_API_KEY"); required("CARTESIA_API_KEY");
  const languageCodes: Record<Language,string> = {English:"EN",Hindi:"HI",Tamil:"TA",Telugu:"TE",Kannada:"KN",Marathi:"MR",Malayalam:"ML"};
  const enabledLanguages=languages.filter(language=>process.env.CARTESIA_VOICE_ID?.trim() || process.env["CARTESIA_VOICE_ID_"+languageCodes[language]]?.trim());
  if (!enabledLanguages.length) throw Error("Configure at least one Cartesia voice ID.");
  if (token.length < 32 || !phone.test(from) || !Number.isInteger(maxCalls) || maxCalls < 1 || maxCalls > 100) throw Error("Invalid gateway token length, caller number or concurrency");
  return {token, origin:publicUrl.origin, authId:required("VOBIZ_AUTH_ID"), authToken:required("VOBIZ_AUTH_TOKEN"), from, database:process.env.TAALPOST_GATEWAY_DB || ".taalpost/gateway.sqlite", maxCalls,enabledLanguages,
    runFollowup:callbackRunner(process.env.TAALPOST_CALL_ACTIONS_URL,token)};
}
function parseJob(value: unknown): JobInput | null {
  const data = record(value);
  const {phone: destination, contactName, agentId, language, brief, callerId} = data;
  if (typeof destination !== "string" || !phone.test(destination) || typeof contactName !== "string" || !contactName.trim() || contactName.length > 160 ||
      typeof agentId !== "string" || !uuid.test(agentId) || !languages.includes(language as Language) || typeof brief !== "string" || !brief.trim() || brief.length > 8000 ||
      (callerId!==undefined && (typeof callerId!=="string" || !phone.test(callerId)))) return null;
  const property=data.property===undefined ? undefined : readPropertyProject(data.property);
  const shop=data.shop===undefined ? undefined : readShopFacts(data.shop);
  const followup=data.followup===undefined ? undefined : readCallFollowupGrant(data.followup);
  if (property===null || shop===null || (shop && property) || followup===null || (followup?.visits && !property)) return null;
  return {phone:destination, contactName:contactName.trim(), agentId, language:language as Language, brief:brief.trim(), callerId, property, shop, followup};
}
class RequestError extends Error {
  constructor(readonly status: number, message: string, readonly reason?:string) { super(message); }
}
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
function escapeXml(text: string) { return text.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;"); }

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
    return createHmac("sha256",config.token).update("vobiz-gateway:v1:" + id + ":" + purpose).digest("base64url");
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
      const response = await carrierFetch("https://api.vobiz.ai/api/v1/Account/"+encodeURIComponent(config.authId)+"/Call/", {
        method:"POST", redirect:"error", signal:AbortSignal.timeout(12_000),
        headers:{"Content-Type":"application/json","X-Auth-ID":config.authId,"X-Auth-Token":config.authToken},
        body:JSON.stringify({from:input.callerId || config.from,to:input.phone,answer_url:callback(id,"answer"),answer_method:"POST",
          ring_url:callback(id,"ring"),ring_method:"POST",hangup_url:callback(id,"hangup"),hangup_method:"POST",ring_timeout:40,time_limit:callLimit}),
      });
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
      return respond(res,200,'<Response><Stream bidirectional="true" keepCallAlive="true" audioTrack="inbound" contentType="audio/x-mulaw;rate=8000" streamTimeout="'+callLimit+'">'+escapeXml(media)+'</Stream><Hangup/></Response>',true);
    } else {
      const cause = [payload.HangupCause,payload.CallStatus].join(" ").toLowerCase().replaceAll("_","-");
      const durationRaw = payload.Duration;
      const seconds = String(durationRaw ?? "").match(/^\d+$/) ? Math.min(Number(durationRaw),86400) : undefined;
      const busy=/busy/.test(cause);
      const unanswered=/no-answer|no-user-responding|originator-cancel|timeout/.test(cause);
      let status:Status;
      if (!latest.connected && busy) status="busy";
      else if (!latest.connected && unanswered) status="no-answer";
      else if (busy || unanswered || /fail|reject|error|unallocated|unavailable|invalid/.test(cause)) status="failed";
      else status=latest.connected || (seconds ?? 0)>0 ? "completed" : "failed";
      const connectedSeconds=status==="busy" || status==="no-answer" ? 0 : seconds;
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
      attachMedia(ws,job,speech,turn=>addTurn(job.id,turn),() => {
        if (!active(getJob(job.id)!)) return;
        // Media failure terminates the XML stream before the carrier confirms it released the line.
        db.prepare("INSERT OR REPLACE INTO disconnecting(job_id,deadline) VALUES(?,?)").run(job.id,Date.now()+(callLimit+60)*1000);
        finish(job.id,"failed","The audio or speech service failed.");
      },config.runFollowup,config.enabledLanguages);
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

function attachMedia(ws: WebSocket, job: Row, speech: SpeechProvider, append: (turn:Turn)=>void, fail:()=>void, runFollowup?:RunCallFollowup, enabledLanguages?:Language[]) {
  const input = JSON.parse(job.input) as JobInput;
  const context=input.property ? {property:input.property,recipientName:input.contactName} : input.shop ? {shop:input.shop} : undefined;
  let language=input.language;
  const greeting=()=>input.shop ? shopOpeningLine(language,input.shop.name) : openingLine(language,input.property?.name);
  const actionDialogue=()=>createCallFollowupDialogue(language,input.followup ?? {token:"",whatsapp:false,visits:false},
    runFollowup ?? (async()=>({status:"unavailable"})));
  let followup=actionDialogue();
  let recognizer: ReturnType<SpeechProvider["openRecognition"]> | undefined;
  let streamId = "";
  let generation: AbortController | undefined;
  let waiting: {id:string; text:string; heard?:()=>void} | undefined;
  let closed = false;
  let goodbyeTimer: ReturnType<typeof setTimeout> | undefined;
  let repeatTimer: ReturnType<typeof setTimeout> | undefined;
  let awaitingTranscript = false;
  let askedToRepeat = false;
  let turns = JSON.parse(job.transcript) as Turn[];
  const startTimer = setTimeout(() => end(true),8_000);
  const lifetime = setTimeout(() => end(false),callLimit*1000);
  function command(value: Record<string, unknown>) {
    if (!closed && ws.readyState===WebSocket.OPEN) ws.send(JSON.stringify({...value,streamId}));
  }
  function end(failed: boolean) {
    if (closed) return;
    closed = true; clearTimeout(startTimer); clearTimeout(lifetime);
    clearTimeout(goodbyeTimer);
    clearTimeout(repeatTimer);
    generation?.abort();
    try {recognizer?.close();} catch {failed=true;}
    if (failed) {
      try {fail();} catch {console.error("Unable to persist a gateway call failure.");}
    }
    if (ws.readyState===WebSocket.OPEN) ws.close(failed ? 1011 : 1000);
  }
  function add(turn:Turn) {
    append(turn);
    turns=[...turns.slice(-19),turn];
  }
  function interrupt() {
    if (closed || goodbyeTimer || (!generation && !waiting)) return;
    generation?.abort(); generation=undefined; waiting=undefined;
    command({event:"clearAudio"});
  }
  function finishGoodbye() {
    // The answer XML hangs up when Vobiz leaves the keepCallAlive stream.
    command({event:"stop"});
    end(false);
  }
  function sayGoodbye(text:string) {
    // Stop even if synthesis or the playback acknowledgment stalls.
    goodbyeTimer=setTimeout(finishGoodbye,8_000);
    void speak(text);
  }
  async function speak(initial?: string, continuation?:string) {
    if (closed) return;
    const controller = new AbortController();
    generation=controller;
    const {signal} = controller;
    const timeout=setTimeout(() => {if (generation===controller) end(true);},150_000);
    try {
      const reply=!initial ? followup?.(continuation ?? turns.at(-1)?.text ?? "",signal) : undefined;
      const actionReply=reply instanceof Promise ? await reply : reply;
      if (closed || signal.aborted) return;
      const text=initial || actionReply?.text || await speech.reply({language,brief:input.brief,history:turns.map((t,index)=>({role:t.speaker==="Agent" ? "assistant" : "user",content:index===turns.length-1 ? continuation ?? t.text : t.text})),context},signal);
      if (closed || signal.aborted) return;
      if (!text.trim() || text.length>8000) throw Error("Invalid speech response");
      let sent=0;
      let audioStart=0;
      for await (const bytes of speech.synthesize(text,language,signal)) {
        if (closed || signal.aborted) return;
        for (let i=0;i<bytes.length;i+=320) {
          if (!audioStart) audioStart=Date.now();
          // Keep about 200 ms ready to play. Fast synthesis must not build a large carrier queue.
          const ahead=audioStart+sent/8-Date.now()-200;
          if (ahead>0) await delay(Math.ceil(ahead),undefined,{signal});
          if (closed || signal.aborted) return;
          if (ws.bufferedAmount>256_000 || sent+Math.min(320,bytes.length-i)>960_000) throw Error("Speech exceeded output limit");
          const frame=bytes.subarray(i,i+320);
          sent+=frame.length;
          command({event:"playAudio",media:{contentType:"audio/x-mulaw",sampleRate:8000,payload:frame.toString("base64")}});
        }
      }
      if (closed || signal.aborted) return;
      if (!sent) throw Error("No audio returned");
      waiting={id:randomUUID(),text,heard:actionReply?.heard};
      command({event:"checkpoint",name:waiting.id});
    } catch {if (!signal.aborted && !closed) end(true);}
    finally {clearTimeout(timeout); if (generation===controller) generation=undefined;}
  }
  ws.on("message",(raw,binary) => {
    if (closed) return;
    try {
      if (binary) throw Error("Expected JSON");
      const event=record(JSON.parse(raw.toString()));
      if (event.event==="start") {
        const start=record(event.start), format=record(start.mediaFormat);
        if (streamId || typeof start.streamId!=="string" || !start.streamId || start.streamId.length>128 || !uuid.test(String(start.callId)) ||
            (job.carrier && start.callId!==job.carrier) || format.encoding!=="audio/x-mulaw" || Number(format.sampleRate)!==8000) throw Error("Unsupported stream");
        streamId=start.streamId;
        clearTimeout(startTimer);
        let recognitionVersion=0;
        const openRecognition=(version:number)=>speech.openRecognition(language,{
          onSpeechStart:() => {
            if (version!==recognitionVersion) return;
            clearTimeout(repeatTimer);
            awaitingTranscript=true;
            interrupt();
          },
          onSpeechEnd:() => {
            if (version!==recognitionVersion || closed || goodbyeTimer || !awaitingTranscript) return;
            clearTimeout(repeatTimer);
            // Give recognition time to finalize. A false start can interrupt the call without producing usable text.
            repeatTimer=setTimeout(() => {
              awaitingTranscript=false;
              if (askedToRepeat) {sayGoodbye(unheardGoodbye(language)); return;}
              askedToRepeat=true;
              const retry=turns.some(turn=>turn.speaker==="Agent") ? repeatLine(language) : greeting();
              void speak(retry);
            },1500);
          },
          onTranscript:(value:string) => {
            const text=value.trim().slice(0,4000);
            if (version!==recognitionVersion || closed || goodbyeTimer || !text) return;
            try {
              clearTimeout(repeatTimer);
              awaitingTranscript=false;
              askedToRepeat=false;
              interrupt();
              add({speaker:"Contact",text});
              const goodbye=refusalGoodbye(language,text);
              if (goodbye) {sayGoodbye(goodbye); return;}
              const preference=readCallLanguageRequest(text);
              if (preference && preference.language!==language && (!enabledLanguages || enabledLanguages.includes(preference.language))) {
                recognitionVersion++;
                recognizer?.close();
                language=preference.language;
                followup=actionDialogue();
                recognizer=openRecognition(recognitionVersion);
                if (!turns.some(turn=>turn.speaker==="Agent")) void speak(greeting());
                else if (preference.continuation) void speak(undefined,preference.continuation);
                else void speak(languageSwitchLine(language));
                return;
              }
              void speak();
            }
            catch {end(true);}
          },
          onError:() => {if (version===recognitionVersion && !goodbyeTimer) end(true);},
        });
        recognizer=openRecognition(recognitionVersion);
        void speak(greeting());
      } else if (event.event==="media") {
        if (!recognizer || (event.streamId && event.streamId!==streamId)) throw Error("Unexpected media");
        const media=record(event.media);
        if (media.track && media.track!=="inbound") return;
        if (typeof media.payload!=="string" || media.payload.length>22_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(media.payload)) throw Error("Invalid frame");
        if (!goodbyeTimer) recognizer.write(Buffer.from(media.payload,"base64"));
      } else if (event.event==="playedStream" && waiting && event.name===waiting.id) {
        add({speaker:"Agent",text:waiting.text}); waiting.heard?.(); waiting=undefined;
        if (goodbyeTimer) finishGoodbye();
      } else if (event.event==="stop") {end(false);}
    } catch {end(true);}
  });
  ws.on("error",() => end(true));
  ws.on("close",() => end(false));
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
