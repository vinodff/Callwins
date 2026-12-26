import { ApiError } from "../lib/domain";
import { contactHasOptedOut } from "../lib/property";
import type { Language, Workspace } from "../lib/types";
import { readAction, signAction } from "./action-tokens";
import { ensureContactAllowsCalls } from "./recipients";

export interface HandoffSettings {
  number:string;
  timeZone?:string;
  start:string;
  end:string;
  days:number[];
  callbacks:boolean;
}
export interface HandoffContext { language:Language; topic:string }
export interface HandoffTarget { owner:string; agentId:string; id:string; phone:string }
interface Callback extends HandoffContext {
  id:string;
  phone:string;
  when:string;
  requestedAt:string;
  closedAt?:string;
}
interface HandoffWorkspace extends Workspace {
  agentHandoffs?:Record<string,{settings:string;requests:string[]}>;
}
const defaults:HandoffSettings={number:"",start:"09:00",end:"18:00",days:[1,2,3,4,5],callbacks:false};
const clock=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
const indian=/^\+91[6-9]\d{9}$/;
const scope=(owner:string,agentId:string,kind:string)=>JSON.stringify(["handoff-v1",owner,agentId,kind]);

// Each deployment entry represents a separately verified, consenting staff line.
// No number in the conversation, agent prompt or raw workspace can expand this list.
export function verifiedLines(owner:string,agentId:string) {
  try {
    const values=JSON.parse(process.env.CALLWINS_HANDOFF_NUMBERS || "{}")?.[owner]?.[agentId];
    return Array.isArray(values) ? [...new Set(values.filter((v):v is string=>typeof v==="string" && indian.test(v)))] : [];
  } catch {return [];}
}

export function transferEnabled() {
  return process.env.CALLWINS_ENABLE_HANDOFF==="true" && process.env.CALLWINS_HOSTED_VOICE==="true" &&
    process.env.TAALPOST_ENABLE_LIVE_CALLS==="true";
}

export function withinHours(settings:HandoffSettings,now:Date) {
  const local=new Intl.DateTimeFormat("en-GB",{timeZone:settings.timeZone ?? "Asia/Kolkata",
    weekday:"short",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(now);
  const part=(name:string)=>local.find(value=>value.type===name)?.value ?? "";
  const time=part("hour")+":"+part("minute");
  return settings.days.includes(["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].indexOf(part("weekday"))) && time>=settings.start && time<settings.end;
}

function readPolicy(state:HandoffWorkspace,owner:string,agentId:string) {
  if (!/^[\w-]{1,128}$/.test(agentId) || !state.agents.some(a=>a.id===agentId)) throw new ApiError("Save an agent first.",404);
  const row=state.agentHandoffs?.[agentId];
  const settings=readAction(scope(owner,agentId,"policy"),row?.settings) as HandoffSettings|null;
  return settings ?? defaults;
}

function requestsFor(state:HandoffWorkspace,owner:string,agentId:string) {
  const rows=state.agentHandoffs?.[agentId]?.requests;
  if (!Array.isArray(rows)) return [];
  return rows.map(value=>readAction(scope(owner,agentId,"callback"),value) as Callback|null)
    .filter((row):row is Callback=>!!row);
}

export function handoffView(state:HandoffWorkspace,owner:string,agentId:string) {
  const settings=readPolicy(state,owner,agentId);
  const lines=verifiedLines(owner,agentId).filter(number=>!contactHasOptedOut(state,number));
  const requests=requestsFor(state,owner,agentId).map(row=>{
    const blocked=contactHasOptedOut(state,row.phone);
    return {...row,blocked,phone:blocked ? "" : row.phone};
  });
  return {settings:{...settings,number:lines.includes(settings.number) ? settings.number : ""},
    requests,lines,enabled:transferEnabled()};
}
export type HandoffView=ReturnType<typeof handoffView>;

export function changeHandoff(state:HandoffWorkspace,owner:string,agentId:string,body:Record<string,unknown>) {
  readPolicy(state,owner,agentId);
  if (body.action==="complete") {
    const requests=requestsFor(state,owner,agentId);
    const request=requests.find(row=>row.id===body.id);
    if (!request) throw new ApiError("Callback request not found.",404);
    if (request.closedAt) return false;
    request.closedAt=new Date().toISOString();
    state.agentHandoffs![agentId].requests=requests.map(row=>signAction(scope(owner,agentId,"callback"),row));
    return;
  }
  const {number,start,end,days,callbacks}=body;
  const timeZone=body.timeZone ?? "Asia/Kolkata";
  if (typeof timeZone!=="string" || timeZone.length>80 || !/^(?:UTC|[A-Za-z_]+\/[A-Za-z_+\-/0-9]+)$/.test(timeZone)) throw new ApiError("Choose a valid time zone.");
  try {new Intl.DateTimeFormat("en",{timeZone});} catch {throw new ApiError("Choose a valid time zone.");}
  if (body.action!=="configure" || typeof number!=="string" || typeof callbacks!=="boolean" ||
      typeof start!=="string" || !clock.test(start) || typeof end!=="string" || !clock.test(end) || start>=end ||
      !Array.isArray(days) || days.length<1 || days.length>7 || days.some(day=>!Number.isInteger(day) || day<0 || day>6)) {
    throw new ApiError("Select weekdays and set a same-day time range in your team’s time zone.");
  }
  if (number) {
    if (!verifiedLines(owner,agentId).includes(number)) throw new ApiError("Select a verified team number.",403);
    ensureContactAllowsCalls(state,number);
  }
  state.agentHandoffs ??= {};
  const requests=state.agentHandoffs[agentId]?.requests;
  const settings=signAction(scope(owner,agentId,"policy"),{number,start,end,days:[...new Set(days)],timeZone,callbacks});
  state.agentHandoffs[agentId]={settings,requests:Array.isArray(requests) ? requests : []};
}

export function availability(state:Workspace,target:HandoffTarget,callerId:string,now:Date) {
  const {owner,agentId,id,phone}=target;
  const policy=readPolicy(state,owner,agentId);
  const call=state.liveCalls?.find(row=>row.id===id && row.agentId===agentId && row.phone===phone);
  if (!call || ["completed","failed","busy","no-answer"].includes(call.status) || !indian.test(phone) || contactHasOptedOut(state,phone)) return {callbacks:false};
  const {number,callbacks}=policy;
  const canTransfer=transferEnabled() && number && number!==callerId && number!==phone &&
    verifiedLines(owner,agentId).includes(number) && !contactHasOptedOut(state,number) && withinHours(policy,now);
  return {callbacks,number:canTransfer ? number : undefined};
}

export function recordCallback(state:HandoffWorkspace,target:HandoffTarget,context:HandoffContext,when:string,now:Date) {
  if (!availability(state,target,"",now).callbacks) throw new ApiError("Callbacks unavailable.",409);
  const {owner,agentId,id,phone}=target;
  const requests=requestsFor(state,owner,agentId);
  const existing=requests.find(row=>row.id===id);
  if (existing) {
    if (existing.when!==when || existing.closedAt) throw new ApiError("Callback already requested.",409);
    return false;
  }
  const open=requests.filter(row=>!row.closedAt);
  if (open.length>=100) throw new ApiError("Callback queue full.",409);
  const completed=requests.filter(row=>row.closedAt).slice(0,20);
  const entry:Callback={id,phone,when,topic:context.topic,language:context.language,requestedAt:now.toISOString()};
  state.agentHandoffs![agentId].requests=[entry,...open,...completed].map(row=>signAction(scope(owner,agentId,"callback"),row));
}
