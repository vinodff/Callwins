import {createHash} from "node:crypto";
import {ApiError} from "../lib/domain";
import {canonicalPhone} from "../lib/phone";
import {contactHasOptedOut} from "../lib/property";
import {remoteAdminRequest, remoteAdminUpdate} from "../lib/remote";
import {missedCallerName, missedCallNoMessage, shopLanguages, type ShopProfile, type ShopRequest, type Workspace} from "../lib/types";
import {attachMissedCallEmailNotice} from "./missed-call-email";

type Assignment={ownerId:string;destination:string;shopNumber?:string};
export interface InboundShop {ownerId:string;destination:string;name:string;language:ShopProfile["language"];shopNumber?:string}
interface CallBinding {owner:string;destination:string}
const table="/rest/v1/callswins_inbound_calls";
const e164=/^[+][1-9]\d{7,14}$/;
const uuid=/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

function assignments():Assignment[] {
  const encoded=process.env.CALLSWINS_INBOUND_ROUTES?.trim();
  if (!encoded) return [];
  const invalid=()=>new ApiError("Check the shop number assignments in the server configuration.",503);
  let value:unknown;
  try { value=JSON.parse(encoded); } catch { throw invalid(); }
  if (!value || typeof value!=="object" || Array.isArray(value)) throw invalid();
  return Object.entries(value).map(([destination,entry])=>{
    const ownerId=typeof entry==="string" ? entry : entry?.ownerId;
    const shopNumber=typeof entry==="object" ? entry?.shopNumber : undefined;
    if (!e164.test(destination) || typeof ownerId!=="string" || !uuid.test(ownerId) ||
        (shopNumber!==undefined && (typeof shopNumber!=="string" || !e164.test(shopNumber) || shopNumber===destination))) throw invalid();
    return {ownerId:ownerId.toLowerCase(),destination,shopNumber};
  });
}

export function inboundDestinationFor(ownerId:string):string|null {
  return assignments().find(route=>route.ownerId===ownerId)?.destination ?? null;
}

function receiptKey(callId:string) {
  if (typeof callId!=="string" || !/^[a-z\d][a-z\d_.:-]{0,127}$/i.test(callId)) throw new ApiError("Invalid carrier call reference.",400);
  return createHash("sha256").update("vobiz\0"+callId).digest("hex");
}

interface InboundBackend {
  binding(key:string,initial?:CallBinding):Promise<{owner:string|null;destination:string}|null>;
  shop(owner:string):Promise<ShopProfile|undefined>;
  update(owner:string,apply:(state:Workspace)=>void|false):Promise<Workspace>;
  ready():Promise<boolean>;
}

export const hostedInboundBackend:InboundBackend={
  async binding(key,initial) {
    if (initial) {
      const saved=await remoteAdminRequest(table,"POST",{call_key:key,...initial});
      if (saved.ok) return initial;
      // Another answer delivery may already have claimed the primary key.
      if (saved.status!==409) throw new ApiError("Could not save the incoming call.",503);
    }
    const read=await remoteAdminRequest(table+"?select=owner,destination&call_key=eq."+key,"GET");
    if (!read.ok) throw new ApiError("Could not read the incoming call.",503);
    const [row]=await read.json() as {owner:string|null;destination:string}[];
    return row ?? null;
  },
  async shop(owner) {
    const read=await remoteAdminRequest("/rest/v1/workspaces?select=shop:data->shop&owner=eq."+owner,"GET");
    if (!read.ok) throw new ApiError("Could not load the assigned shop.",503);
    return (await read.json() as {shop?:ShopProfile}[])[0]?.shop;
  },
  update:remoteAdminUpdate,
  async ready() {
    return (await remoteAdminRequest(table+"?select=call_key&limit=0","GET")).ok;
  },
};

async function shopFor(backend:InboundBackend,route:Assignment):Promise<InboundShop|null> {
  const shop=await backend.shop(route.ownerId);
  if (!shop || typeof shop.name!=="string" || !shop.name.trim() || !shopLanguages.includes(shop.language)) return null;
  return {...route,name:shop.name.slice(0,100),language:shop.language};
}

export interface InboundRequestInput {
  ownerId:string; destination:string; callId:string; caller?:string; need?:string; callbackRequested?:boolean;
}

/** A need or affirmative callback can arrive after a hangup. Fill in missing facts only. */
function mergeRequest(state:Workspace,input:InboundRequestInput,id:string,phone:string|null,need:string) {
  if (!state.shop || state.profile.id!==input.ownerId) throw new ApiError("The assigned shop is unavailable.",404);
  const requests=state.shopRequests ??= [];
  let row=requests.find(request=>request.id===id);
  if (row && (row.source!=="missed-call" || row.incomingDestination!==input.destination || (phone && row.phone && row.phone!==phone)))
    throw new ApiError("The incoming call does not match the saved request.",409);
  const now=new Date().toISOString();
  let changed=false;
  if (!row) {
    row={id,source:"missed-call",incomingDestination:input.destination,name:missedCallerName,request:missedCallNoMessage,
      createdAt:now,status:"open",permissionToCall:false,permissionToMessage:false,inboundVersion:0};
    requests.unshift(row);
    changed=true;
  }
  if (phone && !row.phone) {
    row.phone=phone;
    row.name=state.contacts.find(contact=>contact.phone===phone)?.name || missedCallerName;
    changed=true;
  }
  const newNeed=Boolean(need && !row.inboundNeedCaptured);
  if (newNeed) {
    row.request=need;
    row.inboundNeedCaptured=true;
    changed=true;
  }
  const optedOut=row.phone && contactHasOptedOut(state,row.phone);
  if (optedOut && row.status==="open") {
    row.status="opted-out";
    row.permissionToCall=false;
    changed=true;
  }
  const newConsent=Boolean(input.callbackRequested===true && phone && !row.inboundCallbackRecorded);
  if (newConsent) {
    row.inboundCallbackRecorded=true;
    row.permissionToCall=!optedOut && row.status!=="opted-out";
    changed=true;
  }
  if (newNeed || newConsent) row.inboundVersion=(row.inboundVersion ?? 0)+1;
  // An owner can acknowledge the first note while the caller is still on the line.
  // A new fact reopens that request, while a repeated delivery preserves their decision.
  if (!optedOut && row.status!=="opted-out" && (newNeed || newConsent) && (!row.ownerAlertAt || row.alertReadAt || row.status==="done")) {
    row.status="open";
    delete row.completedAt;
    delete row.alertReadAt;
    delete row.emailNotice;
    row.ownerAlertAt=new Date(Math.max(Date.parse(now),row.ownerAlertAt ? Date.parse(row.ownerAlertAt)+1 : 0)).toISOString();
    attachMissedCallEmailNotice(input.ownerId,state,row);
    changed=true;
  }
  if (!changed) return false;
}

export function createInboundStore(backend:InboundBackend) {
  /** Called only on an authenticated carrier answer. A delayed call cannot follow a reassigned DID. */
  async function getInboundShop(destination:string,callId:string):Promise<InboundShop|null> {
    const route=assignments().find(entry=>entry.destination===canonicalPhone(destination));
    if (!route) return null;
    const shop=await shopFor(backend,route);
    if (!shop) return null;
    const pinned=await backend.binding(receiptKey(callId),{owner:route.ownerId,destination:route.destination});
    return pinned?.owner===route.ownerId && pinned.destination===route.destination ? shop : null;
  }

  async function findBoundInboundShop(callId:string):Promise<InboundShop|null> {
    const pinned=await backend.binding(receiptKey(callId));
    if (!pinned) return null;
    const route=assignments().find(entry=>entry.destination===pinned.destination && entry.ownerId===pinned.owner);
    const shop=route && await shopFor(backend,route);
    if (!shop) throw new ApiError("The shop for this incoming call is no longer available.",410);
    return shop;
  }

  async function saveInboundRequest(input:InboundRequestInput):Promise<ShopRequest> {
    const routes=assignments();
    const route=routes.find(entry=>entry.destination===input.destination && entry.ownerId===input.ownerId);
    if (!route) throw new ApiError("This incoming number is no longer assigned to the shop.",409);
    const key=receiptKey(input.callId);
    const pinned=await backend.binding(key);
    if (pinned?.owner!==route.ownerId || pinned.destination!==route.destination) throw new ApiError("The incoming call has no matching answer.",409);
    const candidate=typeof input.caller==="string" ? canonicalPhone(input.caller) : null;
    const phone=candidate && candidate!==route.shopNumber && !routes.some(entry=>entry.destination===candidate) ? candidate : null;
    const need=typeof input.need==="string" ? Array.from(input.need.replace(/[\p{Cc}\s]+/gu," ").trim()).slice(0,500).join("") : "";
    const id="missed-"+key;
    const update=(state:Workspace)=>mergeRequest(state,input,id,phone,need);
    const saved=await backend.update(input.ownerId,update);
    return saved.shopRequests!.find(row=>row.id===id)!;
  }
  return {getInboundShop,findBoundInboundShop,saveInboundRequest};
}
