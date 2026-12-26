import { createHash } from "node:crypto";
import { ApiError, customFields, field, phoneNumber, record, settings } from "../lib/domain";
import { campaignStats, nextCallingTime, type CampaignRecipient, type LiveCampaign } from "../lib/live-campaign";
import { contactHasOptedOut } from "../lib/property";
import { remoteAdminRequest, remoteMode, remoteOwnerEmail } from "../lib/remote";
import { listCarrierCallerIds } from "../lib/telephony-gateway";
import type { Campaign, LiveCall, Workspace } from "../lib/types";
import { readRecipients } from "./recipients";
import { requireConvoWins } from "./convowins";
import { canManageLiveRecipients, gatewayUrl, readVerifiedCarrierCharge, type LiveOperator } from "./workspace";

export interface CampaignRow extends LiveCampaign {
  owner:string;
  data:LiveCampaign["data"] & {agentVersion:string};
}
const table="/rest/v1/callwins_campaigns";
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const iso=(time:number)=>new Date(time).toISOString();
export class CampaignConflict extends ApiError {
  constructor() {super("Campaign changed. Refresh and check its status.",409);}
}

export function campaignsEnabled(actor:LiveOperator) {
  return canManageLiveRecipients(actor) && uuid.test(actor.id) && remoteMode() &&
    gatewayUrl().href===process.env.TAALPOST_GATEWAY_PUBLIC_URL?.replace(/\/$/,"")+"/api/voice/jobs";
}

export async function campaignActor(owner:string):Promise<LiveOperator> {
  const email=await remoteOwnerEmail(owner);
  const actor={id:owner,email:email ?? "",name:"Campaign operator",trustedIdentity:!!email};
  if (!campaignsEnabled(actor)) throw new ApiError("This operator no longer has live calling access.",403);
  return actor;
}

export async function campaignWorkspace(owner:string) {
  const response=await remoteAdminRequest("/rest/v1/workspaces?select=data&owner=eq."+encodeURIComponent(owner),"GET");
  if (!response.ok) throw new ApiError("Unable to read campaign preferences.",503);
  const state=(await response.json() as {data:Workspace}[])[0]?.data;
  if (!state || state.profile.id!==owner) throw new ApiError("Campaign workspace unavailable.",409);
  return state;
}

async function rows(response:Response):Promise<CampaignRow[]> {
  if (!response.ok) throw new ApiError("The live campaign queue is unavailable.",503);
  return response.json();
}
export async function listCampaigns(owner:string) {
  return rows(await remoteAdminRequest(table+"?owner=eq."+encodeURIComponent(owner)+"&order=created.desc","GET"));
}
export async function getCampaign(owner:string,id:unknown) {
  if (typeof id!=="string" || !uuid.test(id)) throw new ApiError("Invalid campaign ID.");
  const row=(await rows(await remoteAdminRequest(table+"?owner=eq."+encodeURIComponent(owner)+"&id=eq."+id,"GET")))[0];
  if (!row) throw new ApiError("Campaign unavailable.",404);
  return row;
}
export async function nextDueCampaign() {
  return (await rows(await remoteAdminRequest(table+"?next_run=lte."+iso(Date.now())+"&order=next_run.asc&limit=1","GET")))[0];
}

// The compare-and-swap also arbitrates between a worker, a pause and a second tab.
export async function saveCampaign(row:CampaignRow) {
  const path=table+"?owner=eq."+row.owner+"&id=eq."+row.id+"&revision=eq."+row.revision;
  const saved=await rows(await remoteAdminRequest(path,"PATCH",{
    status:row.status,next_run:row.next_run,data:row.data,revision:row.revision+1,
  },true));
  if (!saved[0]) throw new CampaignConflict();
  return saved[0];
}

export function campaignView(row:CampaignRow,calls:ReadonlyMap<string,LiveCall>):LiveCampaign {
  const {owner, data, ...publicRow}=row;
  const {agentVersion,recipients,...details}=data;
  // The final carrier charge can arrive after the last scheduler tick.
  const results=recipients.map(({variables,attempts,...person})=>({
    ...person,attempts:attempts.map(attempt=>{
      const call=calls.get(attempt.id);
      if (attempt.charge || call?.campaignId!==row.id) return attempt;
      return {...attempt,charge:readVerifiedCarrierCharge(owner,call)};
    }),
  }));
  return {...publicRow,data:{...details,recipients:results}};
}

function agentVersion(state:Workspace,agentId:string) {
  const agent=state.agents.find(a=>a.id===agentId);
  if (!agent) throw new ApiError("The campaign agent is unavailable.",409);
  return createHash("sha256").update(JSON.stringify([agent,agent.useShopFacts ? state.shop : null])).digest("hex");
}
export function verifyAgent(row:CampaignRow,state:Workspace) {
  if (agentVersion(state,row.data.agentId)!==row.data.agentVersion) throw new ApiError("The agent changed. Review its brief and create a new campaign.",409);
}

// Recheck the paid job after it has reached the gateway, just before the
// carrier request. A paused campaign or newly opted-out contact must stop here.
export async function authorizeCampaignDial(owner:string,campaignId:string,id:string,phone:string,agentId:string,callerId?:string) {
  const [row,state]=await Promise.all([getCampaign(owner,campaignId),campaignWorkspace(owner),campaignActor(owner)]);
  const {data}=row;
  const recipient=data.active===undefined ? undefined : data.recipients[data.active];
  const now=Date.now();
  if (row.status!=="running" || !data.confirmedAt || !recipient || recipient.phone!==phone ||
    data.agentId!==agentId || data.callerId!==callerId || recipient.attempts.at(-1)?.id!==id ||
    recipient.excluded || (data.stopAt!==undefined && now>=data.stopAt) ||
    nextCallingTime(data,now)!==now || exclusion(state,owner,recipient,0,now)) {
    throw new ApiError("Campaign no longer authorizes this call.",409);
  }
  verifyAgent(row,state);
}

export function exclusion(state:Workspace,owner:string,recipient:CampaignRecipient,days:number,now:number) {
  if (!readRecipients(owner,state).includes(recipient.phone)) return "Number not approved";
  if (contactHasOptedOut(state,recipient.phone)) return "Do not call";
  if (!recipient.attempts.length && days && state.liveCalls?.some(call=>call.phone===recipient.phone && Date.parse(call.createdAt)>now-days*86400000)) return "Recently called";
}
export function personalizedBrief(brief:string,recipient:CampaignRecipient) {
  const values:Record<string,string>={...recipient.variables,name:recipient.name,lead_name:recipient.name,phone:recipient.phone};
  return field(brief.replace(/\{([a-zA-Z][a-zA-Z0-9_]{0,39})\}/g,(token,key:string)=>Object.hasOwn(values,key) ? values[key] : token),"Personalized brief",4000);
}

export function prepareCampaign(owner:string,state:Workspace,input:Record<string,unknown>,now=Date.now()):CampaignRow["data"] {
  const name=field(input.name,"Campaign name",100);
  const agent=state.agents.find(a=>a.id===input.agentId);
  if (!agent) throw new ApiError("Choose a voice agent.",404);
  if (!Array.isArray(input.contacts) || !input.contacts.length || input.contacts.length>2000) throw new ApiError("Import 1 to 2,000 contacts.");
  const callerId=phoneNumber(input.callerId);
  const followupWebsite=input.followupWebsite===undefined ? undefined : field(input.followupWebsite,"Follow-up website",2048);
  if (followupWebsite && (!agent.product || !["English","Telugu","Hindi"].includes(agent.language) || !/^https:\/\/[^\s]+$/iu.test(followupWebsite)))
    throw new ApiError("Choose a supported product agent and a connected HTTPS website for WhatsApp.");
  const skipRecentDays=Number(input.skipRecentDays ?? 0);
  if (!Number.isInteger(skipRecentDays) || skipRecentDays<0 || skipRecentDays>365) throw new ApiError("Choose 0 to 365 days for recent calls.");
  const schedule:Pick<Campaign,"startHour"|"endHour"|"days"|"holidays"|"retryDelays"|"channels"|"pending"|"completed"|"status">=
    {startHour:9,endHour:18,channels:1,pending:[],completed:0,status:"draft"};
  settings(schedule,input);
  if (schedule.channels!==1) throw new ApiError("The current calling line supports one live channel.");
  const startAt=input.startAt===undefined ? now : Date.parse(field(input.startAt,"Start date",40));
  if (!Number.isFinite(startAt) || startAt<now-60_000 || startAt>now+365*86400000) throw new ApiError("Choose a future start within one year.");
  const stopAt=input.stopAt===undefined ? undefined : Date.parse(field(input.stopAt,"End date",40));
  if (stopAt!==undefined && (!Number.isFinite(stopAt) || stopAt<=Math.max(now,startAt))) throw new ApiError("Choose an end after the start time.");
  const contacts=new Map(state.contacts.map(c=>[c.phone,c]));
  const unique=new Map<string,CampaignRecipient>();
  for (const item of input.contacts) {
    const raw=record(item);
    const phone=phoneNumber(raw.phone);
    if (unique.has(phone)) continue;
    const recipient:CampaignRecipient={phone,name:field(raw.name,"Contact name",100),attempts:[],
      variables:customFields(raw.variables ?? contacts.get(phone)?.variables)};
    recipient.excluded=exclusion(state,owner,recipient,skipRecentDays,now);
    if (!recipient.excluded) personalizedBrief(agent.brief,recipient);
    unique.set(phone,recipient);
  }
  const recipients=[...unique.values()];
  const count=recipients.filter(r=>!r.excluded).length;
  if (!count) throw new ApiError("No approved recipients remain. Check the approved numbers, opt-outs and recent calls.",409);
  const {startHour,endHour,days,holidays,retryDelays}=schedule;
  const maxAttempts=count*(1+(retryDelays?.length ?? 0));
  const data={name,agentId:agent.id,agentName:agent.name,agentVersion:agentVersion(state,agent.id),callerId,recipients,
    ...(followupWebsite ? {followupWebsite} : {}),
    startHour,endHour,days,holidays,retryDelays,skipRecentDays,startAt,stopAt,maxAttempts,duplicates:input.contacts.length-recipients.length};
  if (stopAt!==undefined && nextCallingTime(data,now)>=stopAt) throw new ApiError("There are no calling hours between the selected dates.");
  return data;
}

export function scheduleNext(row:CampaignRow,now=Date.now()) {
  if (row.data.active!==undefined) {row.next_run=iso(now+12_000);return;}
  row.next_run=null;
  if (row.status!=="running") return;
  const remaining=row.data.recipients.filter(r=>!r.excluded && (!r.attempts.length || r.due!==undefined));
  if (!remaining.length || campaignStats(row).attempts>=row.data.maxAttempts) {
    row.status="completed";
    return;
  }
  const due=Math.min(...remaining.map(r=>r.due ?? now));
  const next=nextCallingTime(row.data,Math.max(now,due));
  if (row.data.stopAt!==undefined && next>=row.data.stopAt) {
    for (const person of remaining) {person.excluded="Outside campaign dates";delete person.due;}
    row.status="completed";
    row.data.notice="The schedule has ended. Remaining recipients were skipped.";
    return;
  }
  row.next_run=iso(next);
}

export async function manageCampaign(actor:LiveOperator,state:Workspace,input:Record<string,unknown>) {
  if (!campaignsEnabled(actor)) throw new ApiError("Live campaigns are unavailable for this account.",403);
  if (input.action==="create") {
    const data=prepareCampaign(actor.id,state,input);
    if (data.followupWebsite) await requireConvoWins(actor.id,data.followupWebsite);
    const saved=await rows(await remoteAdminRequest(table,"POST",{owner:actor.id,data},true));
    return campaignView(saved[0],new Map());
  }
  const row=await getCampaign(actor.id,input.id);
  if (row.revision!==input.revision) throw new ApiError("Review the latest campaign before continuing.",409);
  if (input.action==="start" && (row.status==="draft" || row.status==="paused")) {
    if (input.confirmed!==true || input.maxAttempts!==row.data.maxAttempts) throw new ApiError("Confirm the recipients and maximum attempts before starting.");
    verifyAgent(row,state);
    if (row.data.followupWebsite) await requireConvoWins(actor.id,row.data.followupWebsite);
    const lines=await listCarrierCallerIds();
    if (!lines.callerIds.includes(row.data.callerId)) throw new ApiError("The selected caller ID is unavailable.",409);
    row.data.confirmedAt=Date.now();
    delete row.data.notice;
    row.status="running";
  } else if (input.action==="pause" && row.status==="running") {
    row.status="paused";
  } else if (input.action==="cancel" && !["cancelled","completed"].includes(row.status)) {
    row.status="cancelled";
  } else throw new ApiError("That action is unavailable for this campaign.",409);
  scheduleNext(row);
  return campaignView(await saveCampaign(row),new Map(state.liveCalls?.map(c=>[c.id,c])));
}
