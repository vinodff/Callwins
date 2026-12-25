import { createHash, randomBytes, randomUUID } from "node:crypto";
import { canonicalPhone } from "./phone";
import { languages, outcomes, propertyFollowUpStatuses, shopKinds, shopLanguages, shopScenarios, type Agent, type Campaign, type Contact, type Direction, type Outcome, type Profile, type ShopRequest, type Workspace } from "./types";
import { contactHasOptedOut, isAvailablePropertyVisitSlot, recordPracticePropertyFollowUp, recordPropertyEnquiry } from "./property";
import { readPropertyProject } from "./property-data";
import { readProductFacts } from "./product-facts";
import { isRoomTone } from "./types";
import { readShopFacts, shopFactLimits } from "./shop-facts";
import { buildShopPractice } from "./shop-practice";
import { simulatedProvider } from "./simulation";

export class ApiError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
export function record(value: unknown): Record<string, unknown> {
  if (!value || Array.isArray(value) || typeof value !== "object") throw new ApiError("Expected a JSON object.");
  return value as Record<string, unknown>;
}
export function field(value: unknown, label: string, max: number, min = 1): string {
  if (typeof value !== "string" || value.trim().length < min || value.trim().length > max) throw new ApiError(`${label} must contain ${min}–${max} characters.`);
  return value.trim();
}
export function phoneNumber(value: unknown): string {
  const phone=canonicalPhone(field(value,"Phone number",35));
  if (!phone) throw new ApiError("Enter a 10-digit Indian number or an international number with a country code.");
  return phone;
}
function integer(value: unknown, label: string, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) throw new ApiError(`${label} must be a whole number between ${min} and ${max}.`);
  return value;
}
function choice<T extends string>(value: unknown, choices: readonly T[], label: string): T {
  if (!choices.includes(value as T)) throw new ApiError(`Select a valid ${label}.`);
  return value as T;
}
function findItem<T extends {id: string}>(items: T[], id: unknown, label: string): T {
  const item = items.find(row => row.id === id);
  if (!item) throw new ApiError(`${label} was not found.`, 404);
  return item;
}
export const newSecret = () => randomBytes(32).toString("hex");
export function emptyWorkspace(profile: Profile): Workspace {
  return { profile, agents: [], calls: [], campaigns: [], contacts: [], leadSecret: newSecret() };
}
export function seedDemo(state: Workspace) {
  mutate(state, { type: "agent.save", name: "Meera", language: "Hindi", voice: "Warm", brief: "Follow up on property enquiries and arrange a viewing." });
}
function contactFor(state: Workspace, name: unknown, phone: unknown): Contact {
  const normalized = phoneNumber(phone);
  const cleanName = field(name, "Contact name", 100);
  let contact = state.contacts.find(row => row.phone === normalized);
  if (!contact) {
    if (state.contacts.length >= 5000) throw new ApiError("The workspace contact limit is 5,000.", 409);
    contact = { id: randomUUID(), name: cleanName, phone: normalized, createdAt: new Date().toISOString(), dnd: false };
    state.contacts.unshift(contact);
  }
  return contact;
}
export function customFields(input:unknown):Record<string,string> {
  if (input === undefined) return {};
  const entries = Object.entries(record(input));
  if (entries.length > 30) throw new ApiError("Use at most 30 custom columns.");
  const validated = entries.map(([key,value])=>{
    if (!/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(key) || ["constructor","prototype","name","phone","lead_name"].includes(key)) throw new ApiError("Custom column names must use letters, digits, or underscores and be distinct from name and phone.");
    return [key,field(value,"Column value",300,0)];
  });
  return Object.fromEntries(validated);
}
function placeCall(state: Workspace, agent: Agent, contact: Contact, direction: Direction, source: "test" | "lead" | "campaign", scenario?: Outcome, campaignId?: string, variables?:Record<string,string>) {
  if (direction === "outbound" && contact.dnd) throw new ApiError("This contact is on your do-not-call list.", 409);
  if (state.calls.length >= 10000) throw new ApiError("This workspace has reached its 10,000-call limit.", 409);
  const history = state.calls.filter(call => call.contactId === contact.id && call.agentId === agent.id);
  const context:Record<string,string> = {...(variables ?? contact.variables),name:contact.name,phone:contact.phone,lead_name:contact.name};
  const brief = agent.brief.replace(/\{([a-zA-Z][a-zA-Z0-9_]{0,39})\}/g,(token,key:string)=>Object.hasOwn(context,key) ? context[key] : token).slice(0,8000);
  const call=simulatedProvider.simulate({ agent:{...agent,brief}, contact, direction, source, scenario, attempt:history.length, previous:history[0], signingSecret:state.leadSecret, campaignId });
  state.calls.unshift(call);
  recordPracticePropertyFollowUp(state,call);
}
export function intake(state: Workspace, agentId: string, data: Record<string,unknown>, key?: string) {
  const variables=customFields(data.variables);
  const fingerprint = key ? createHash("sha256").update(JSON.stringify([phoneNumber(data.phone),field(data.name,"Contact name",100),Object.entries(variables).sort()])).digest("hex") : undefined;
  if (key) {
    const existing = state.calls.find(call => call.agentId === agentId && call.intakeKey === key);
    if (existing) {
      if (existing.intakeFingerprint !== fingerprint) throw new ApiError("This idempotency key was used with different contact data.",409);
      return existing;
    }
  }
  const agent = findItem(state.agents, agentId, "Agent");
  const contact=contactFor(state, data.name, data.phone);
  if (data.variables !== undefined) contact.variables={...contact.variables,...variables};
  placeCall(state, agent, contact, "outbound", "lead");
  state.calls[0].intakeKey = key;
  state.calls[0].intakeFingerprint = fingerprint;
  if (variables.source) state.calls[0].leadSource=variables.source;
  return state.calls[0];
}

export function intakeCallback(state:Workspace,agentId:string,data:Record<string,unknown>,key:string|undefined) {
  if (!key) throw new ApiError("Send an Idempotency-Key for this callback request.");
  if (data.permissionToCall!==true) throw new ApiError("Confirm that the contact agreed to a callback.");
  const name=field(data.name,"Contact name",100);
  const phone=phoneNumber(data.phone);
  const source=field(data.source ?? "Website form","Lead source",100);
  const automatic=data.mode==="live-callback";
  const keyHash=createHash("sha256").update(JSON.stringify([agentId,key])).digest("hex");
  const leads=state.callbackLeads ??= [];
  const replay=leads.find(lead=>lead.keyHash===keyHash);
  if (replay) {
    if (replay.name!==name || replay.phone!==phone || replay.source!==source || replay.automatic!==automatic) {
      throw new ApiError("This idempotency key belongs to a different callback.",409);
    }
    return {lead:replay,created:false};
  }
  findItem(state.agents,agentId,"Voice agent");
  if (contactHasOptedOut(state,phone)) throw new ApiError("This contact is on your do-not-call list.",409);
  if (leads.length>=5000) throw new ApiError("The callback inbox is full.",409);
  contactFor(state,name,phone);
  const lead={id:randomUUID(),agentId,name,phone,source,automatic,keyHash,permissionAt:new Date().toISOString()};
  leads.unshift(lead);
  return {lead,created:true};
}

export function intakePropertyEnquiry(state:Workspace,agentId:string,data:Record<string,unknown>,key:string|undefined) {
  if (!key) throw new ApiError("Send an Idempotency-Key to protect this enquiry from repeats.");
  if (data.permissionToCall!==true) throw new ApiError("The prospect must agree to a callback before you submit their enquiry.");
  const name=field(data.name,"Contact name",100);
  const phone=phoneNumber(data.phone);
  const fit={budget:field(data.budget ?? "","Budget",120,0) || undefined,
    preferredArea:field(data.preferredArea ?? "","Preferred area",120,0) || undefined,
    timeline:field(data.timeline ?? "","Timeline",120,0) || undefined};
  const source=field(data.source ?? "Website form","Lead source",100);
  const fingerprint=createHash("sha256").update(JSON.stringify([name,phone,fit,source])).digest("hex");
  const receipts=state.propertyIntakeReceipts ??= [];
  const replay=receipts.find(row=>row.agentId===agentId && row.key===key);
  if (replay) {
    if (replay.fingerprint!==fingerprint) throw new ApiError("This idempotency key was used with different enquiry data.",409);
    return {id:replay.followUpId,created:false};
  }
  const agent=findItem(state.agents,agentId,"Voice agent");
  if (!agent.property) throw new ApiError("Choose an agent configured for property enquiries.",409);
  if (contactHasOptedOut(state,phone)) {
    throw new ApiError("This contact is on your do-not-call list.",409);
  }
  contactFor(state,name,phone);
  const followUp=recordPropertyEnquiry(state,{agentId,projectName:agent.property.name,projectLocation:agent.property.location,
    contactName:name,phone,createdAt:new Date().toISOString(),notes:`Enquiry received from ${source}. The prospect requested a callback.`,details:fit});
  receipts.push({agentId,key,fingerprint,followUpId:followUp.id});
  return {id:followUp.id,created:true};
}
export function settings(campaign:Pick<Campaign,"channels"|"startHour"|"endHour"|"days"|"holidays"|"retryDelays"|"retrySchedule"|"pending"|"completed"|"status">, data: Record<string, unknown>) {
  if (data.channels !== undefined) campaign.channels = integer(data.channels, "Channels", 1, 25);
  if (data.startHour !== undefined) campaign.startHour = integer(data.startHour, "Opening hour", 0, 23);
  if (data.endHour !== undefined) campaign.endHour = integer(data.endHour, "Closing hour", 1, 24);
  if (campaign.startHour >= campaign.endHour) throw new ApiError("Closing hour must be later than opening hour.");
  if (data.retryDelays !== undefined) {
    if (!Array.isArray(data.retryDelays) || data.retryDelays.length>3 || data.retryDelays.some(value=>![30,120,1440].includes(value))) throw new ApiError("Choose retry delays of 30 minutes, 2 hours, or 1 day.");
    const delays=[...new Set<number>(data.retryDelays)].sort((a,b)=>a-b);
    if (campaign.retrySchedule?.length) {
      campaign.retrySchedule=campaign.retrySchedule.flatMap(job=>{
        const oldDelay=campaign.retryDelays?.[job.attempt-1];
        const delay=delays[job.attempt-1];
        if (!delay) {campaign.completed++;return [];}
        if (delay===oldDelay) return [job];
        const due=Date.parse(job.dueAt);
        const previousAttempt=oldDelay && Number.isFinite(due) ? due-oldDelay*60000 : Date.now();
        return [{...job,dueAt:new Date(previousAttempt+delay*60000).toISOString()}];
      });
      if (!campaign.pending.length && !campaign.retrySchedule.length) campaign.status="completed";
    }
    campaign.retryDelays=delays;
  }
  if (data.days !== undefined) {
    if (!Array.isArray(data.days) || data.days.length < 1 || data.days.length > 7) throw new ApiError("Select at least one calling day.");
    campaign.days = [...new Set(data.days.map(day=>integer(day,"Weekday",0,6)))].sort();
  }
  if (data.holidays !== undefined) {
    if (!Array.isArray(data.holidays) || data.holidays.length > 366) throw new ApiError("Supply at most 366 holiday dates.");
    campaign.holidays = [...new Set(data.holidays.map(value=>{
      if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0,10) !== value) throw new ApiError("Enter holiday dates as YYYY-MM-DD.");
      return value;
    }))].sort();
  }
}
function recentlyCalledContacts(calls:Workspace["calls"], days:number, now=Date.now()) {
  const cutoff=now-days*86400000;
  return new Set(days>0 ? calls.filter(call=>Date.parse(call.createdAt)>cutoff).map(call=>call.contactId) : []);
}
function createCampaign(state: Workspace, data: Record<string, unknown>) {
  const agent = findItem(state.agents, data.agentId, "Agent");
  if (!Array.isArray(data.contacts) || data.contacts.length === 0 || data.contacts.length > 2000) throw new ApiError("Import between 1 and 2,000 contacts per campaign.");
  const skipRecentDays = integer(data.skipRecentDays ?? 0, "Skip recent days", 0, 365);
  const recent = recentlyCalledContacts(state.calls,skipRecentDays);
  const contactIds = new Set<string>();
  const variablesById:Record<string,Record<string,string>>={};
  for (const raw of data.contacts) {
    const entry = record(raw);
    const contact = contactFor(state, entry.name, entry.phone);
    const variables=customFields(entry.variables);
    if (!contact.dnd && !recent.has(contact.id) && !contactIds.has(contact.id)) {
      contactIds.add(contact.id);
      if (entry.variables !== undefined) contact.variables={...contact.variables,...variables};
      variablesById[contact.id]={...contact.variables};
    }
  }
  if (!contactIds.size) throw new ApiError("No eligible contacts remain after applying your calling preferences.");
  const campaign: Campaign = {
    id: randomUUID(), name: field(data.name, "Campaign name", 100), agentId: agent.id, agentName: agent.name,
    status: "draft", channels: 1, createdAt: new Date().toISOString(), completed: 0,
    contactIds: [...contactIds], pending: [...contactIds], startHour: 0, endHour: 24, skipRecentDays,variables:variablesById,
  };
  settings(campaign, data);
  state.campaigns.unshift(campaign);
}
function updateCampaign(state: Workspace, type: string, data: Record<string, unknown>) {
  const campaign = findItem(state.campaigns, data.id, "Campaign");
  if (type === "campaign.edit") {
    if (data.name !== undefined) campaign.name = field(data.name, "Campaign name", 100);
    return settings(campaign, data);
  }
  if (type === "campaign.pause") {
    if (campaign.status === "running") campaign.status = "paused";
    return;
  }
  if (type === "campaign.retry") {
    if (campaign.status !== "completed") throw new ApiError("Finish the campaign before retrying unanswered calls.", 409);
    const latest = new Map<string,string>();
    for (const call of state.calls) if (call.campaignId === campaign.id && !latest.has(call.contactId)) latest.set(call.contactId, call.outcome);
    const pending = campaign.contactIds.filter(id => latest.get(id) === "no-answer" && !findItem(state.contacts, id, "Contact").dnd);
    if (!pending.length) throw new ApiError("There are no unanswered contacts to retry.");
    if (state.calls.length>=10000) throw new ApiError("The workspace has reached its 10,000-call limit.",409);
    campaign.pending = pending;
    campaign.completed = campaign.contactIds.length - campaign.pending.length;
    campaign.status = "running";
    return;
  }
  if (type === "campaign.start") {
    if (!campaign.pending.length && !campaign.retrySchedule?.length) throw new ApiError("This campaign is complete.", 409);
    if (state.calls.length>=10000) throw new ApiError("The workspace has reached its 10,000-call limit.",409);
    campaign.status = "running";
    delete campaign.pauseReason;
    return;
  }
  if (type !== "campaign.step") throw new ApiError("Unknown workspace action.");
  if (campaign.status !== "running") return false as const;
  const available=Math.min(campaign.channels,10000-state.calls.length);
  if (available<=0) {
    campaign.status="paused";
    campaign.pauseReason="Your workspace has reached its 10,000-call limit. The remaining contacts are still queued.";
    return;
  }
  const india = new Date(Date.now() + 19800000);
  const hour = india.getUTCHours();
  if (hour < campaign.startHour || hour >= campaign.endHour || (campaign.days && !campaign.days.includes(india.getUTCDay())) || campaign.holidays?.includes(india.toISOString().slice(0,10))) return false as const;
  const now=Date.now();
  const queue=campaign.retrySchedule ?? [];
  const due=queue.filter(job=>Date.parse(job.dueAt)<=now).slice(0,available);
  if (!campaign.pending.length && queue.length && !due.length) return false as const;
  const agent = findItem(state.agents, campaign.agentId, "Agent");
  const taken=new Set(due.map(job=>job.contactId));
  const remaining=queue.filter(job=>!taken.has(job.contactId));
  const fresh=campaign.pending.splice(0,available-due.length).map(contactId=>({contactId,attempt:0}));
  const recent=recentlyCalledContacts(state.calls,fresh.length ? campaign.skipRecentDays : 0,now);
  const campaignAttempts=recent.size ? new Set(state.calls.filter(call=>call.campaignId===campaign.id).map(call=>call.contactId)) : undefined;
  for (const job of [...due,...fresh]) {
    const contact = findItem(state.contacts, job.contactId, "Contact");
    const skipRecent=job.attempt===0 && recent.has(contact.id) && !campaignAttempts?.has(contact.id);
    if (!contact.dnd && !skipRecent) {
      placeCall(state, agent, contact, "outbound", "campaign", undefined, campaign.id, campaign.variables?.[contact.id]);
      const delay=campaign.retryDelays?.[job.attempt];
      if (state.calls[0].outcome==="no-answer" && delay) {
        remaining.push({contactId:contact.id,attempt:job.attempt+1,dueAt:new Date(now+delay*60000).toISOString()});
        continue;
      }
    }
    campaign.completed++;
  }
  if (queue.length || remaining.length) campaign.retrySchedule=remaining;
  if (!campaign.pending.length && !remaining.length) campaign.status = "completed";
}
const visitDuration=30*60_000;

function futureSchedule(value:unknown,label:string) {
  const time=field(value,label,35);
  const timestamp=Date.parse(time);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString()!==time || timestamp<=Date.now()) {
    throw new ApiError(`Choose a future ${label.toLowerCase()}.`);
  }
  return time;
}

function addVisitSlot(state:Workspace,data:Record<string,unknown>) {
  const agent=findItem(state.agents,data.agentId,"Voice agent");
  if (!agent.property) throw new ApiError("Set up a property agent before adding visit slots.",409);
  const startsAt=futureSchedule(data.startsAt,"Visit time");
  const slots=state.propertyVisitSlots ??= [];
  if (slots.some(slot=>slot.agentId===agent.id && Math.abs(Date.parse(slot.startsAt)-Date.parse(startsAt))<visitDuration)) {
    throw new ApiError("This time overlaps another 30-minute visit slot for the agent.",409);
  }
  slots.push({id:randomUUID(),agentId:agent.id,projectName:agent.property.name,projectLocation:agent.property.location,startsAt});
}

function removeVisitSlot(state:Workspace,id:unknown) {
  const slot=findItem(state.propertyVisitSlots ?? [],id,"Visit slot");
  if (state.propertyFollowUps?.some(row=>row.source!=="practice" && row.visitSlotId===slot.id && row.status==="booked")) {
    throw new ApiError("Move or close the live booking before removing its slot.",409);
  }
  state.propertyVisitSlots=state.propertyVisitSlots?.filter(row=>row.id!==slot.id);
}

function updatePropertyFollowUp(state:Workspace,data:Record<string,unknown>) {
  const all=state.propertyFollowUps ?? [];
  const followUp=findItem(all,data.id,"Follow-up");
  const status=choice(data.status,propertyFollowUpStatuses,"follow-up status");
  const optedOut=followUp.details?.optOut || (followUp.source!=="practice" && contactHasOptedOut(state,followUp.phone));
  if (optedOut && status!=="closed" && status!=="attended") throw new ApiError("The caller asked to stop. Close the follow-up to release the booking.",409);
  if (status==="booked") {
    const slot=findItem(state.propertyVisitSlots ?? [],data.visitSlotId,"Visit slot");
    if (!isAvailablePropertyVisitSlot(state,followUp,slot)) {
      throw new ApiError("That slot is no longer available for this follow-up. Choose another time.",409);
    }
    followUp.visitSlotId=slot.id;
    followUp.visitAt=slot.startsAt;
  } else if (status==="attended") {
    if (!followUp.visitAt || !["booked","attended"].includes(followUp.status)) throw new ApiError("Book a visit before marking it attended.",409);
    if (followUp.source!=="practice" && Date.parse(followUp.visitAt)>Date.now()) throw new ApiError("Mark the visit attended after its scheduled time.",409);
  } else {
    if (status==="callback") followUp.callbackAt=futureSchedule(data.callbackAt,"Callback time");
    delete followUp.visitAt;
    delete followUp.visitSlotId;
  }
  if (status!=="callback") delete followUp.callbackAt;
  followUp.status=status;
  followUp.updatedAt=new Date().toISOString();
}

function saveShop(state:Workspace,value:unknown) {
  const shop=record(value);
  state.shop={name:field(shop.name,"Shop name",shopFactLimits.name),kind:choice(shop.kind,shopKinds,"business type"),language:choice(shop.language,shopLanguages,"practice language"),
    hours:field(shop.hours ?? "","Opening hours",shopFactLimits.hours,0),address:field(shop.address ?? "","Shop address",shopFactLimits.address,0),
    services:field(shop.services ?? "","Services",shopFactLimits.services,0),priceNotes:field(shop.priceNotes ?? "","Price information",shopFactLimits.priceNotes,0)};
}

function shopRequestTime(value:unknown) {
  if (value===undefined) return;
  const time=field(value,"Callback time",35);
  const millis=Date.parse(time);
  if (!Number.isFinite(millis) || new Date(millis).toISOString()!==time) throw new ApiError("Choose a valid date and time for the callback.");
  return time;
}

function addShopRequest(state:Workspace,request:Omit<ShopRequest,"id"|"createdAt"|"status">) {
  const requests=state.shopRequests ??= [];
  if (requests.some(row=>row.status==="open" && row.name===request.name && row.source===request.source &&
      row.phone===request.phone && row.request===request.request && row.dueAt===request.dueAt &&
      row.permissionToCall===request.permissionToCall && row.permissionToMessage===request.permissionToMessage)) return false as const;
  requests.unshift({...request,id:randomUUID(),createdAt:new Date().toISOString(),status:"open"});
}

export function prepareShopContact(state:Workspace,id:unknown,channel:unknown) {
  if (channel!=="call" && channel!=="whatsapp") throw new ApiError("Choose a contact method.");
  const row=findItem(state.shopRequests ?? [],field(id,"Customer request",100),"Customer request");
  const phone=row.phone && canonicalPhone(row.phone);
  if (!state.shop || row.source==="practice" || row.status!=="open" || !phone || contactHasOptedOut(state,phone) ||
      !(channel==="call" ? row.permissionToCall : row.permissionToMessage)) {
    throw new ApiError("Contact permission is unavailable for this request. Refresh the request before trying again.",409);
  }
  return {phone,shopName:state.shop.name};
}

function updateShop(state:Workspace,action:string,data:Record<string,unknown>) {
  if (action==="shop.save") {
    if (data.baseline!==undefined) {
      const baseline=data.baseline===null ? null : record(data.baseline);
      const stored=state.shop;
      if ((!baseline && stored) || (baseline && (!stored || (["name","kind","language","hours","address","services","priceNotes"] as const)
          .some(key=>baseline[key]!==stored[key])))) {
        throw new ApiError("Your shop details changed in another tab. Close this form and reopen it to review the latest details.",409);
      }
    }
    return saveShop(state,data.shop);
  }
  if (!state.shop) throw new ApiError("Save your shop details first.",409);
  if (action==="shop.practice") {
    const scenario=choice(data.scenario,shopScenarios,"practice scenario");
    const {request}=buildShopPractice(state.shop,scenario);
    if (!request) throw new ApiError("This practice call does not need a reply.",409);
    return addShopRequest(state,{name:"Sample customer",request,source:"practice",permissionToCall:false,permissionToMessage:false});
  }
  if (action==="shop.request.add") {
    const phone=phoneNumber(data.phone);
    if (contactHasOptedOut(state,phone)) throw new ApiError("This customer asked you to stop contacting them.",409);
    return addShopRequest(state,{name:field(data.name,"Customer name",100),phone,request:field(data.request,"Customer request",400),source:"manual",
      dueAt:shopRequestTime(data.dueAt),permissionToCall:data.permissionToCall===true,permissionToMessage:data.permissionToMessage===true});
  }
  if (action!=="shop.request.update" && action!=="shop.alert.read") throw new ApiError("Unknown shop action.");
  const requests=state.shopRequests ?? [];
  const row=findItem(requests,data.id,"Customer request");
  if (row.source==="missed-call" && (action==="shop.alert.read" || data.status==="done") && data.version!==row.inboundVersion) {
    throw new ApiError("This caller added information. Review the updated request before marking it handled.",409);
  }
  if (action==="shop.alert.read") {
    if (row.source!=="missed-call" || !row.ownerAlertAt) throw new ApiError("There is no missed-call alert for this request.",409);
    if (row.alertReadAt) return false;
    row.alertReadAt=new Date().toISOString();
    return;
  }
  const status=choice(data.status,["open","done","opted-out"] as const,"request status");
  if (row.status==="opted-out" && status!=="opted-out") throw new ApiError("This customer asked you to stop contacting them.",409);
  if (status==="open" && row.phone && contactHasOptedOut(state,row.phone)) throw new ApiError("This customer asked you to stop contacting them.",409);
  if (status==="opted-out") {
    if (row.source==="practice" || !row.phone) throw new ApiError("This request has no customer phone number.",409);
    const contact=state.contacts.find(contact=>contact.phone===row.phone);
    if (contact) contact.dnd=true;
    else if (state.contacts.length<5000) contactFor(state,row.name,row.phone).dnd=true;
    for (const request of requests) {
      if (request.phone!==row.phone || request.source==="practice") continue;
      request.permissionToCall=false;
      request.permissionToMessage=false;
      if (request.status!=="done" || request===row) request.status="opted-out";
      if (request.ownerAlertAt) request.alertReadAt ??= new Date().toISOString();
    }
    return;
  }
  if (status==="open" && data.dueAt!==undefined) row.dueAt=shopRequestTime(data.dueAt);
  if (status==="open") delete row.completedAt;
  else {
    row.completedAt ??= new Date().toISOString();
    if (row.ownerAlertAt) row.alertReadAt ??= row.completedAt;
  }
  row.status=status;
}

/** Mutates a private copy. The repository commits it atomically only after this returns. */
export function mutate(state: Workspace, raw: unknown) {
  const data = record(raw);
  const type = field(data.type, "Action", 50);
  if (type === "agent.save") {
    const existing = data.id !== undefined ? findItem(state.agents, data.id, "Agent") : undefined;
    const fields = { name: field(data.name, "Agent name", 80), language: choice(data.language, languages, "language"), voice: field(data.voice, "Voice", 80), brief: field(data.brief, "Call brief", 4000) };
    const property=data.property===undefined || data.property===null ? data.property : readPropertyProject(data.property);
    if (data.property!=null && !property) throw new ApiError("Enter a project name and location, and keep approved facts within the field limits.");
    if (data.useShopFacts!==undefined && typeof data.useShopFacts!=="boolean") throw new ApiError("Choose whether to use your shop facts.");
    const useShopFacts=data.useShopFacts ?? existing?.useShopFacts;
    const savedProperty=data.property===undefined ? existing?.property : property;
    const product=data.product===undefined ? existing?.product : data.product===null ? null : readProductFacts(data.product);
    if (data.product!=null && !product) throw new ApiError("Add a product name and overview. Each answer can contain up to 360 characters.");
    if (product && (savedProperty || useShopFacts)) throw new ApiError("Choose one source for the agent’s answers.");
    if (data.roomTone!==undefined && !isRoomTone(data.roomTone)) throw new ApiError("Choose a valid office sound level.");
    const roomTone=data.roomTone ?? existing?.roomTone;
    if (useShopFacts && savedProperty) throw new ApiError("Choose shop facts or property facts for this agent.");
    if (useShopFacts && !readShopFacts(state.shop)) throw new ApiError("Save your business details in My shop first.");
    if (existing) {
      Object.assign(existing,fields);
      if (property) existing.property=property;
      else if (data.property===null) delete existing.property;
      if (useShopFacts) existing.useShopFacts=true;
      else delete existing.useShopFacts;
    } else state.agents.unshift({id:randomUUID(),createdAt:new Date().toISOString(),...fields,...(property ? {property} : {}),...(useShopFacts ? {useShopFacts:true} : {})});
    const agent=existing ?? state.agents[0];
    if (product) agent.product=product;
    else delete agent.product;
    if (roomTone) agent.roomTone=roomTone;
    else delete agent.roomTone;
  } else if (type === "agent.delete") {
    const agent = findItem(state.agents, data.id, "Agent");
    if (state.campaigns.some(c => c.agentId === agent.id)) throw new ApiError("This agent is used by a saved campaign.", 409);
    state.agents = state.agents.filter(a => a.id !== agent.id);
  } else if (type === "contact.add") {
    const normalized = phoneNumber(data.phone);
    if (state.contacts.some(c => c.phone === normalized)) throw new ApiError("This number is already in your contacts.", 409);
    contactFor(state, data.name, normalized);
  } else if (type === "contact.dnd") {
    if (typeof data.dnd !== "boolean") throw new ApiError("Choose a valid do-not-call preference.");
    findItem(state.contacts, data.id, "Contact").dnd = data.dnd;
  } else if (type === "campaign.create") createCampaign(state, data);
  else if (type.startsWith("campaign.")) return updateCampaign(state, type, data);
  else if (type === "call.test") {
    const agent = findItem(state.agents, data.agentId, "Agent");
    const direction = choice(data.direction, ["inbound", "outbound"] as const, "direction");
    const scenario = data.scenario === undefined ? undefined : choice(data.scenario, outcomes, "outcome");
    placeCall(state, agent, contactFor(state, data.name, data.phone), direction, "test", scenario);
  } else if (type === "visit.slot.add") addVisitSlot(state,data);
  else if (type === "visit.slot.remove") removeVisitSlot(state,data.id);
  else if (type === "followup.update") updatePropertyFollowUp(state,data);
  else if (type.startsWith("shop.")) return updateShop(state,type,data);
  else if (type === "integration.rotate") state.leadSecret = newSecret();
  else if (type === "profile.save") state.profile.name = field(data.name, "Display name", 100);
  else throw new ApiError("Unknown workspace action.");
}
