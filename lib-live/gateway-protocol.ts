import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { WebSocket } from "ws";
import { readPropertyProject } from "../lib/property-data";
import { readShopFacts } from "../lib/shop-facts";
import { readProductFacts, type ProductFacts } from "../lib/product-facts";
import { createRoomTone } from "./room-tone";
import { attentionCue, hesitationCue, listenerCue, nameCue, productClosing, productOpening, productSignOff, rememberAnswer, retrievalQuestion, voiceFeedback, type ProductMemory } from "./product-dialogue";
import { liveFacts, traceVoice, turnPause, withheld, type VoiceLookup, type VoicePath } from "./voice-turn";
import type { HandoffDialogue } from "./handoff-dialogue";
import { commercialTopics } from "./knowledge-policy";
import { possibleAmount } from "../lib/product-claims";
import { identityLine, languageTurn } from "./conversation-controls";
import { isRoomTone, languages, type Language, type PropertyProject, type RoomTone, type ShopFacts } from "../lib/types";
import { callbackRunner, createCallFollowupDialogue, readCallFollowupGrant, type CallFollowupGrant, type RunCallFollowup } from "./call-followup";
import { openingLine, refusalGoodbye, repeatLine, unheardGoodbye } from "./conversation-style";
import { shopOpeningLine } from "./shop-dialogue";
import { type SpeechProvider } from "./speech";

export type Status = "queued" | "ringing" | "connected" | "completed" | "failed" | "no-answer" | "busy";
export type Turn = { speaker: "Agent" | "Contact"; text: string };
export interface JobInput { phone: string; contactName: string; agentId: string; language: Language; brief: string; callerId?: string; property?: PropertyProject; shop?: ShopFacts; product?:ProductFacts; roomTone?:RoomTone; followup?:CallFollowupGrant }
export interface Row { id: string; fingerprint: string; input: string; status: Status; duration: number; transcript: string; summary: string; created: number; connected: number | null; carrier: string | null }
export interface Config { token: string; origin: string; authId: string; authToken: string; from: string; database: string; maxCalls: number; enabledLanguages?: Language[]; runFollowup?:RunCallFollowup }

export const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const phone = /^\+[1-9]\d{6,14}$/;
export const callLimit = 600;
export const openStatuses: Status[] = ["queued", "ringing", "connected"];

export function callWasRefused(job:Row) {
  const {language}=JSON.parse(job.input) as JobInput;
  const turns=JSON.parse(job.transcript) as Turn[];
  const lastCaller=turns.findLast(turn=>turn.speaker==="Contact");
  return !!lastCaller && !!refusalGoodbye(language,lastCaller.text);
}

export function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string,unknown> : {};
}
export function equal(left: string, right: string) {
  return timingSafeEqual(createHash("sha256").update(left).digest(), createHash("sha256").update(right).digest());
}
export function configFromEnv(): Config {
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
export function parseJob(value: unknown): JobInput | null {
  const data = record(value);
  const {phone: destination, contactName, agentId, language, brief, callerId} = data;
  if (typeof destination !== "string" || !phone.test(destination) || typeof contactName !== "string" || !contactName.trim() || contactName.length > 160 ||
      typeof agentId !== "string" || !uuid.test(agentId) || !languages.includes(language as Language) || typeof brief !== "string" || !brief.trim() || brief.length > 8000 ||
      (callerId!==undefined && (typeof callerId!=="string" || !phone.test(callerId)))) return null;
  const property=data.property===undefined ? undefined : readPropertyProject(data.property);
  const shop=data.shop===undefined ? undefined : readShopFacts(data.shop);
  const product=data.product===undefined ? undefined : readProductFacts(data.product);
  if (product===null || (product && (property || shop)) || (data.roomTone!==undefined && !isRoomTone(data.roomTone))) return null;
  const followup=data.followup===undefined ? undefined : readCallFollowupGrant(data.followup);
  if (property===null || shop===null || (shop && property) || followup===null || (followup?.visits && !property)) return null;
  return {phone:destination, contactName:contactName.trim(), agentId, language:language as Language, brief:brief.trim(), callerId, property, shop, product, roomTone:data.roomTone, followup};
}
export class RequestError extends Error {
  constructor(readonly status: number, message: string, readonly reason?:string) { super(message); }
}
export function escapeXml(text: string) { return text.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;"); }


export function callbackSignature(token:string,id:string,purpose:string) {
  return createHmac("sha256",token).update("vobiz-gateway:v1:" + id + ":" + purpose).digest("base64url");
}

export function dispatchCall(config: Config, input: JobInput, id:string, callback:(id:string, purpose:string)=>string, limit:number, carrierFetch:typeof fetch) {
  return carrierFetch("https://api.vobiz.ai/api/v1/Account/"+encodeURIComponent(config.authId)+"/Call/", {
    method:"POST", redirect:"error", signal:AbortSignal.timeout(12_000),
    headers:{"Content-Type":"application/json","X-Auth-ID":config.authId,"X-Auth-Token":config.authToken},
    body:JSON.stringify({from:input.callerId || config.from,to:input.phone,answer_url:callback(id,"answer"),answer_method:"POST",
      ring_url:callback(id,"ring"),ring_method:"POST",hangup_url:callback(id,"hangup"),hangup_method:"POST",ring_timeout:40,time_limit:limit}),
  });
}

export function hangupResult(payload: Record<string,unknown>, connected:number|null) {
  const cause = [payload.HangupCause,payload.CallStatus].join(" ").toLowerCase().replaceAll("_","-");
  const durationRaw = payload.Duration;
  const seconds = String(durationRaw ?? "").match(/^\d+$/) ? Math.min(Number(durationRaw),86400) : undefined;
  const busy=/busy/.test(cause);
  const unanswered=/no-answer|no-user-responding|originator-cancel|timeout/.test(cause);
  let status:Status;
  if (!connected && busy) status="busy";
  else if (!connected && unanswered) status="no-answer";
  else if (busy || unanswered || /fail|reject|error|unallocated|unavailable|invalid/.test(cause)) status="failed";
  else status=connected || (seconds ?? 0)>0 ? "completed" : "failed";
  const connectedSeconds=status==="busy" || status==="no-answer" ? 0 : seconds;
  return {status,seconds,connectedSeconds};
}

export function streamXml(media:string, limit:number, statusUrl?:string) {
  const recovery=statusUrl ? ' maxRetries="1" statusCallbackMethod="POST" statusCallbackUrl="'+escapeXml(statusUrl)+'"' : "";
  return '<Response><Stream bidirectional="true" keepCallAlive="true" audioTrack="inbound" contentType="audio/x-mulaw;rate=8000" streamTimeout="'+limit+'"'+recovery+'>'+escapeXml(media)+'</Stream><Hangup/></Response>';
}

export function streamStart(event:Record<string,unknown>) {
  const start=record(event.start),format=record(start.mediaFormat);
  if (event.event!=="start" || typeof start.streamId!=="string" || !start.streamId || start.streamId.length>128 ||
      typeof start.callId!=="string" || !uuid.test(start.callId) || format.encoding!=="audio/x-mulaw" || Number(format.sampleRate)!==8000) {
    throw new RequestError(400,"Unsupported stream");
  }
  return {callId:start.callId,streamId:start.streamId};
}

export function attachMedia(ws: WebSocket, job: Row, speech: SpeechProvider, append: (turn:Turn)=>void, fail:()=>void, runFollowup?:RunCallFollowup, enabledLanguages?:Language[], limit=callLimit, handoff?:HandoffDialogue, lookup?:VoiceLookup, resume?:string) {
  const input = JSON.parse(job.input) as JobInput;
  const memory:ProductMemory={clarifications:0};
  let speechEnded=0,started=Date.now();
  let fragment:string|undefined;
  let offering=false;
  const context=input.property ? {property:input.property,recipientName:input.contactName} : input.shop ? {shop:input.shop} : input.product ? {product:input.product} : undefined;
  const mix=input.roomTone ? createRoomTone(input.roomTone) : undefined;
  let roomTimer:ReturnType<typeof setInterval>|undefined;
  let audioUntil=0;
  let language=input.language;
  const greeting=()=>input.product ? productOpening(language,input.product)
    : input.shop ? shopOpeningLine(language,input.shop.name) : openingLine(language,input.property?.name);
  const followup=createCallFollowupDialogue(language,input.followup ?? {token:"",whatsapp:false,visits:false},
    runFollowup ?? (async()=>({status:"unavailable"})),input.product?.answers.website &&
      !commercialTopics(input.product.answers.website).length && !possibleAmount(input.product.answers.website)
      ? input.product.answers.website : undefined);
  let recognizer: ReturnType<SpeechProvider["openRecognition"]> | undefined;
  let streamId = "";
  let generation: AbortController | undefined;
  let waiting: {id:string; text:string; heard?:()=>void; actionReply?:boolean; revision?:number} | undefined;
  let closed = false;
  let goodbyeTimer: ReturnType<typeof setTimeout> | undefined;
  let pendingThanks:string|undefined;
  let repeatTimer: ReturnType<typeof setTimeout> | undefined;
  let interruptionTimer:ReturnType<typeof setTimeout>|undefined;
  let pausedAudio:ReturnType<typeof Promise.withResolvers<void>>|undefined;
  let suggestingTeam=false;
  function resumeSpeech() {
    pausedAudio?.resolve();
    pausedAudio=undefined;
  }
  let shortCue=false;
  let namePromptUntil=0;
  let promptedAfterPause=false;
  let awaitingTranscript = false;
  let askedToRepeat = false;
  let turns = JSON.parse(job.transcript) as (Turn & {actionReply?:boolean;revision?:number})[];
  // Only a carrier playback checkpoint confirms an introduction. Do not infer it
  // from synthesis starting, or forget it when the short history rolls over.
  let introduced=turns.some(turn=>turn.speaker==="Agent");
  const startTimer = setTimeout(() => end(true),8_000);
  const lifetime = setTimeout(() => end(false),limit*1000);
  function command(value: Record<string, unknown>) {
    if (!closed && ws.readyState===WebSocket.OPEN) ws.send(JSON.stringify({...value,streamId}));
  }
  function play(frame:Buffer,speaking:boolean) {
    const bytes=mix ? mix(frame,speaking) : frame;
    command({event:"playAudio",media:{contentType:"audio/x-mulaw",sampleRate:8000,payload:bytes.toString("base64")}});
    audioUntil=Math.max(audioUntil,Date.now())+bytes.length/8;
  }
  function startOffice() {
    if (!mix) return;
    const silence=Buffer.alloc(320,255);
    // Share the carrier timeline with speech. Never build up a background queue
    // or attach a transcript checkpoint to a room-only frame.
    roomTimer=setInterval(()=>{
      if (closed || goodbyeTimer || ws.readyState!==WebSocket.OPEN || ws.bufferedAmount>16_000 || audioUntil>Date.now()+12) return;
      try { play(silence,false); } catch { end(true); }
    },40);
  }
  function end(failed: boolean) {
    if (closed) return;
    closed = true; clearTimeout(startTimer); clearTimeout(lifetime);
    clearInterval(roomTimer);
    resumeSpeech();
    clearTimeout(interruptionTimer);
    clearTimeout(goodbyeTimer);
    clearTimeout(repeatTimer);
    generation?.abort();
    handoff?.close();
    followup?.clear();
    try {recognizer?.close();} catch {failed=true;}
    if (failed) {
      traceVoice("failed",Date.now()-started,language);
      try {fail();} catch {console.error("Unable to persist a gateway call failure.");}
    }
    if (ws.readyState===WebSocket.OPEN) ws.close(failed ? 1011 : 1000);
  }
  function add(turn:Turn, actionReply=false,revision?:number) {
    append(turn);
    turns=[...turns.slice(-19),{...turn,actionReply,revision}];
  }
  function interrupt() {
    resumeSpeech();
    if (closed || goodbyeTimer || (!generation && !waiting)) return;
    traceVoice("interruption",Date.now()-started,language);
    if (offering) followup?.clear();
    if (suggestingTeam) handoff?.clear();
    suggestingTeam=false;
    offering=false;
    generation?.abort(); generation=undefined; waiting=undefined;
    audioUntil=0;
    command({event:"clearAudio"});
  }
  function finishGoodbye() {
    // The answer XML hangs up when Vobiz leaves the keepCallAlive stream.
    command({event:"stop"});
    end(false);
  }
  function sayGoodbye(text:string) {
    pendingThanks=undefined;
    // Stop even if synthesis or the playback acknowledgment stalls.
    goodbyeTimer=setTimeout(finishGoodbye,8_000);
    void speak(text);
  }
  async function speak(initial?: string, continuation?:string, acknowledgment?:string, query?:string) {
    if (closed) return;
    const began=Date.now();
    started=began;
    const ended=initial ? began : speechEnded || began;
    speechEnded=0;
    const controller = new AbortController();
    generation=controller;
    const {signal} = controller;
    const timeout=setTimeout(() => {if (generation===controller) end(true);},150_000);
    try {
      const question=continuation ?? turns.at(-1)?.text ?? "";
      const prompt=query || question;
      const request=retrievalQuestion(memory,prompt);
      const human=!initial && handoff ? await handoff.respond(question,turns,signal,language) : undefined;
      if (closed || signal.aborted) return;
      if (human || acknowledgment) followup?.clear();
      const reply=human ?? (!initial && !acknowledgment ? followup?.(question,signal,{language,turns,topic:memory.topic}) : undefined);
      const actionReply=reply instanceof Promise ? await reply : reply;
      if (closed || signal.aborted) return;
      offering=!!actionReply?.heard;
      const opening=!!initial && !introduced && initial===greeting();
      const lookupStart=Date.now();
      const knowledge=input.product && lookup && (opening || (!initial && !actionReply && !acknowledgment))
        ? await liveFacts(lookup,input.product,opening ? "" : request) : undefined;
      if (closed || signal.aborted) return;
      if (knowledge) traceVoice("lookup",Date.now()-lookupStart,language,undefined,knowledge.revision);
      if (knowledge?.unavailable) traceVoice("knowledge_unavailable",Date.now()-began,language);
      const product=knowledge?.product ?? input.product;
      const history=turns.map((t,index)=>{
        const previous=t.speaker==="Agent";
        // Never replay or translate a superseded price after review or revocation.
        const sensitive=previous && knowledge && (t.revision!==knowledge.revision || knowledge.blocked.length>0) &&
          (commercialTopics(t.text).length || possibleAmount(t.text));
        return {...(t.actionReply ? {actionReply:true}:{}),role:previous ? "assistant" as const : "user" as const,
          content:sensitive ? "" : index===turns.length-1 ? prompt : t.text};
      });
      const feedback=product && !initial && voiceFeedback(language,prompt);
      const held=knowledge && !initial && !feedback ? withheld(language,request,knowledge) : undefined;
      const answer=(opening && knowledge ? productOpening(language,knowledge.product) : initial) || actionReply?.text || acknowledgment || feedback || held ||
        await speech.reply({language,brief:input.brief,history,context:product && (knowledge || memory.topic || memory.device || memory.clarifications)
          ? {product,memory:{...memory},knowledge} : context},signal);
      if (closed || signal.aborted) return;
      // The policy reply is already safe. Classifying its own word "price"
      // again would discard the deadline acknowledged in the first pass.
      const safe=knowledge && !initial && !held ? withheld(language,possibleAmount(answer) ? "pricing "+answer : answer,knowledge) ?? answer : answer;
      const path:VoicePath=actionReply ? "action" : initial || acknowledgment || feedback ? "control" : held || safe!==answer ? "unverified" :
        product && Object.values(product.answers).some(value=>value && (value===safe || value.includes(safe))) ? "approved" :
        knowledge?.snippets.some(s=>s.text===safe) ? "search" : "model";
      traceVoice("decision",Date.now()-began,language,path,knowledge?.revision);
      const observed=!initial && !actionReply && !acknowledgment && handoff ? handoff.observe(safe,turns,language) : safe;
      const identity=!initial && !introduced && product ? identityLine(language,product) : undefined;
      const text=identity && !observed.includes(identity) ? identity+" "+observed : observed;
      suggestingTeam=observed!==safe;
      if (!text.trim() || text.length>8000) throw Error("Invalid speech response");
      let sent=0;
      for await (const bytes of speech.synthesize(text,language,signal,input.product ? "conversational" : undefined)) {
        if (closed || signal.aborted) return;
        for (let i=0;i<bytes.length;i+=320) {
          const ahead=audioUntil-Date.now()-160;
          if (ahead>0) await delay(Math.ceil(ahead),undefined,{signal});
          // Don't discard a whole answer on voice activity alone. Stop feeding
          // audio while recognition distinguishes a short cue from a new turn.
          if (pausedAudio) await pausedAudio.promise;
          if (closed || signal.aborted) return;
          if (ws.bufferedAmount>256_000 || sent+Math.min(320,bytes.length-i)>960_000) throw Error("Speech exceeded output limit");
          const frame=bytes.subarray(i,i+320);
          if (!sent) traceVoice("first_audio",Date.now()-ended,language,path,knowledge?.revision);
          sent+=frame.length;
          play(frame,true);
        }
      }
      if (closed || signal.aborted) return;
      if (!sent) throw Error("No audio returned");
      waiting={id:randomUUID(),text,revision:knowledge?.revision,actionReply:!!actionReply,heard:actionReply?.heard ??
        (!initial && product && !actionReply && !acknowledgment ? ()=>rememberAnswer(memory,product,prompt,safe) : undefined)};
      command({event:"checkpoint",name:waiting.id});
    } catch {if (!signal.aborted && !closed) end(true);}
    finally {clearTimeout(timeout); if (generation===controller) generation=undefined;}
  }
  handoff?.bind(text=>{
    if (!closed && !generation && !waiting && !goodbyeTimer && !awaitingTranscript) void speak(text);
  });
  ws.on("message",(raw,binary) => {
    if (closed) return;
    try {
      if (binary) throw Error("Expected JSON");
      const event=record(JSON.parse(raw.toString()));
      if (event.event==="start") {
        const start=streamStart(event);
        if (streamId || (job.carrier && start.callId!==job.carrier)) throw Error("Unsupported stream");
        streamId=start.streamId;
        clearTimeout(startTimer);
        let recognitionVersion=0;
        const openRecognition=(version:number)=>speech.openRecognition(language,{
          onSpeechStart:() => {
            if (version!==recognitionVersion || closed || goodbyeTimer) return;
            clearTimeout(repeatTimer);
            clearTimeout(interruptionTimer);
            awaitingTranscript=true;
            // A short "hmm" often means keep going. Sustained speech or a
            // meaningful final transcript still clears the carrier buffer.
            shortCue=!!input.product && !offering && (!handoff?.pending() || suggestingTeam) && !!(generation || waiting);
            if (shortCue) interruptionTimer=setTimeout(()=>{
              if (!generation && !waiting) return;
              pausedAudio ??= Promise.withResolvers<void>();
              interruptionTimer=setTimeout(()=>{shortCue=false;interrupt();},1500);
            },introduced ? 240 : 550);
            else interrupt();
          },
          onSpeechEnd:() => {
            if (version!==recognitionVersion || closed || goodbyeTimer || !awaitingTranscript) return;
            speechEnded=Date.now();
            clearTimeout(interruptionTimer);
            clearTimeout(repeatTimer);
            // Give recognition time to finalize. A false start can interrupt the call without producing usable text.
            repeatTimer=setTimeout(() => {
              awaitingTranscript=false;
              resumeSpeech();
              if (shortCue) {shortCue=false;speechEnded=0;return;}
              fragment=undefined;
              handoff?.clear();
              followup?.clear();
              if (pendingThanks) {sayGoodbye(pendingThanks);return;}
              if (askedToRepeat) {sayGoodbye(unheardGoodbye(language)); return;}
              askedToRepeat=true;
              const retry=introduced ? repeatLine(language) : greeting();
              void speak(retry);
            },1500);
          },
          onTranscript:(value:string) => {
            const text=value.trim().slice(0,4000);
            if (version!==recognitionVersion || closed || goodbyeTimer || !text) return;
            try {
              clearTimeout(interruptionTimer);
              clearTimeout(repeatTimer);
              resumeSpeech();
              awaitingTranscript=false;
              askedToRepeat=false;
              if (speechEnded) traceVoice("recognized",Date.now()-speechEnded,language);
              const attention=!!input.product && attentionCue(text);
              const hesitation=attention && language==="Telugu" && hesitationCue(text);
              const named=input.product && nameCue(text,input.product);
              if (!named) namePromptUntil=0;
              // The carrier can acknowledge the last frame before the recognizer
              // finalizes the overlap. A real answer to that offer still counts.
              const speaking=!!(generation || waiting);
              const pending=handoff?.pending() || followup?.pending();
              const echoedName=named && !offering && (shortCue || speaking || (!pending && Date.now()<namePromptUntil));
              const listening=echoedName || (shortCue && hesitation) ||
                (shortCue && !pending && listenerCue(text)) ||
                (attention && speaking && (!introduced || shortCue || hesitation));
              shortCue=false;
              // Keep the raw event for review without displacing the caller's
              // question in retrieval, the active model request or a staff brief.
              if (listening) {speechEnded=0;append({speaker:"Contact",text});return;}
              if (named) namePromptUntil=Date.now()+4000;
              interrupt();
              add({speaker:"Contact",text});
              const trailingThanks=pendingThanks && (listenerCue(text) || hesitation) ? pendingThanks : undefined;
              pendingThanks=undefined;
              const turn=languageTurn(language,text,enabledLanguages);
              const goodbye=refusalGoodbye(language,text) || (input.product && !handoff?.requested(turn.question) &&
                productClosing(language,turn.question,introduced ? turns.findLast(turn=>turn.speaker==="Agent")?.text : greeting())) || trailingThanks;
              if (goodbye || turn.ack) {fragment=undefined;followup?.clear();handoff?.clear();}
              // Recognition can split "thank you" and "but what about ...".
              // Fresh speech cancels this pause before we commit to hanging up.
              if (goodbye && input.product && (trailingThanks || productSignOff(turn.question)==="thanks")) {
                pendingThanks=goodbye;
                repeatTimer=setTimeout(()=>sayGoodbye(goodbye),600);
                return;
              }
              if (goodbye) {sayGoodbye(goodbye); return;}
              if (!introduced && (attention || named)) {void speak(greeting());return;}
              const pause=input.product && !turn.ack && turnPause(turn.question);
              if (pause) {
                fragment=pause.join ? turn.question : undefined;
                followup?.clear();
                handoff?.clear();
                traceVoice("wait",pause.delay,language);
                repeatTimer=setTimeout(()=>{
                  fragment=undefined;
                  void speak(language==="Telugu" ? "ఆ, చెప్పండి. వింటున్నా." : language==="Hindi" ? "जी, बताइए।" : "I’m listening.");
                },pause.delay);
                return;
              }
              // ASR may finalize "ఆ" separately from the rest of a sentence.
              // The next speech start or transcript cancels this single prompt.
              if (hesitation) {
                if (handoff?.pending() || followup?.pending()) {
                  handoff?.clear();
                  followup?.clear();
                }
                if (!promptedAfterPause) repeatTimer=setTimeout(()=>{
                  promptedAfterPause=true;
                  void speak(undefined,"","చెప్పండి, వింటున్నా.");
                },900);
                return;
              }
              promptedAfterPause=false;
              if (turn.language!==language) {
                recognitionVersion++;
                recognizer?.close();
                language=turn.language;
                recognizer=openRecognition(recognitionVersion);
              }
              // A preference is a real turn even if the recognizer is already
              // in that language. Consume pending confirmations, keep raw history.
              if (turn.ack && !introduced && !input.product) void speak(greeting());
              else void speak(undefined,turn.ack ? "" : turn.question,turn.ack,fragment ? fragment+" "+turn.question : undefined);
              fragment=undefined;
            }
            catch {end(true);}
          },
          onError:() => {if (version===recognitionVersion && !goodbyeTimer) end(true);},
        },input.product ? "product" : undefined,input.product);
        recognizer=openRecognition(recognitionVersion);
        startOffice();
        void speak(resume || greeting());
      } else if (event.event==="media") {
        if (!recognizer || (event.streamId && event.streamId!==streamId)) throw Error("Unexpected media");
        const media=record(event.media);
        if (media.track && media.track!=="inbound") return;
        if (typeof media.payload!=="string" || media.payload.length>22_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(media.payload)) throw Error("Invalid frame");
        if (!goodbyeTimer) recognizer.write(Buffer.from(media.payload,"base64"));
      } else if (event.event==="playedStream" && waiting && event.name===waiting.id) {
        traceVoice("played",Date.now()-started,language);
        offering=false;
        suggestingTeam=false;
        introduced=true;
        add({speaker:"Agent",text:waiting.text},waiting.actionReply,waiting.revision); waiting.heard?.(); waiting=undefined;
        if (goodbyeTimer) finishGoodbye();
      } else if (event.event==="stop") {end(false);}
    } catch {end(true);}
  });
  ws.on("error",() => end(true));
  ws.on("close",() => end(false));
}
