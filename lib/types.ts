import type { ProductFacts } from "./product-facts";

export const languages = ["Hindi", "English", "Tamil", "Telugu", "Kannada", "Malayalam", "Marathi"] as const;
export type Language = (typeof languages)[number];
// Existing true settings use the balanced mix.
export type RoomTone=boolean | "soft" | "clear";
export const isRoomTone=(value:unknown):value is RoomTone=>typeof value==="boolean" || value==="soft" || value==="clear";
export const outcomes = ["interested", "callback", "declined", "no-answer"] as const;
export type Outcome = (typeof outcomes)[number];
export type Direction = "inbound" | "outbound";
export interface Profile { id: string; email: string; name: string }
export const shopKinds=["retail","salon","repair","other"] as const;
export const shopLanguages=["English","Hindi","Telugu"] as const;
export const shopScenarios=["hours","services","unknown","price","booking","human"] as const;
export type ShopScenario=typeof shopScenarios[number];
export interface ShopProfile {
  name:string; kind:typeof shopKinds[number]; language:typeof shopLanguages[number];
  hours:string; address:string; services:string; priceNotes:string;
}
export type ShopFacts = Pick<ShopProfile,"name"|"hours"|"address"|"services"|"priceNotes">;
export type ShopRequestStatus="open"|"done"|"opted-out";
export const missedCallerName="Missed caller";
export const missedCallNoMessage="The caller did not leave a message.";
export interface ShopRequest {
  id:string; name:string; phone?:string; request:string; source:"manual"|"practice"|"missed-call"; createdAt:string;
  dueAt?:string; status:ShopRequestStatus; permissionToCall:boolean; permissionToMessage:boolean; completedAt?:string;
  incomingDestination?:string; ownerAlertAt?:string; alertReadAt?:string;
  inboundNeedCaptured?:true; inboundCallbackRecorded?:true; inboundVersion?:number;
  emailNotice?:{proof:string; acceptedAt?:string; attempts?:number; nextAttemptAt?:string};
}
export interface PropertyProject { name:string; location:string; priceGuide:string; details:string; visitNotes:string }
export interface PropertyLeadDetails { budget?:string; preferredArea?:string; timeline?:string; preferredVisit?:string; callbackTime?:string; optOut?:boolean; needsHuman?:boolean }
export const propertyFollowUpStatuses=["open","callback","booked","attended","closed"] as const;
export type PropertyFollowUpStatus=typeof propertyFollowUpStatuses[number];
export interface PropertyFollowUp {
  id:string; agentId:string; projectName:string; projectLocation?:string; contactName:string; phone:string;
  source:"practice"|"live"|"enquiry"; sourceCallId?:string; createdAt:string; updatedAt:string;
  latestCallAt?:string; enquiryAt?:string;
  outcome:LiveCallReview["outcome"]; notes:string; details?:PropertyLeadDetails; status:PropertyFollowUpStatus;
  visitSlotId?:string; visitAt?:string; callbackAt?:string;
}
export interface PropertyVisitSlot {id:string; agentId:string; projectName?:string; projectLocation?:string; startsAt:string}
export interface PropertyIntakeReceipt {agentId:string; key:string; fingerprint:string; followUpId:string}
export interface Agent { id: string; name: string; language: Language; voice: string; brief: string; createdAt: string; property?:PropertyProject; useShopFacts?:true; product?:ProductFacts; roomTone?:RoomTone }
export interface Contact { id: string; name: string; phone: string; createdAt: string; dnd: boolean; variables?: Record<string,string> }
export const carrierStatuses = ["queued","ringing","connected","completed","failed","no-answer","busy"] as const;
export type CarrierStatus = typeof carrierStatuses[number];
export interface LiveCallReview { summary:string; nextStep:string; outcome:"interested" | "callback" | "declined" | "unclear"; property?:PropertyLeadDetails }
export interface LiveCarrierCharge { amountMinor:number; currency:"INR" | "USD"; billableSeconds:number }
export interface LiveCall {
  id: string;
  campaignId?:string;
  campaignName?:string;
  agentId: string;
  agentName: string;
  language: Language;
  brief: string;
  name: string;
  phone: string;
  callerId?: string;
  createdAt: string;
  status: "submitting" | "unconfirmed" | CarrierStatus;
  duration: number;
  transcript: {speaker:"Agent" | "Contact"; text:string}[];
  summary?: string;
  review?: LiveCallReview;
  property?: PropertyProject;
  shop?: ShopFacts;
  product?:ProductFacts;
  roomTone?:RoomTone;
  followup?: {whatsapp:boolean;visits:boolean;expires:number;convoLink?:string};
  carrierCharge?: LiveCarrierCharge;
  carrierChargeProof?: string;
  dispatchAttempt: string;
  dispatchLeaseUntil: number;
  gatewayId?: string;
  gatewayProof?: string;
}
export type LiveCallView = Pick<LiveCall, "id" | "campaignId" | "campaignName" | "agentId" | "agentName" | "language" | "name" | "phone" | "callerId" | "createdAt" | "status" | "duration" | "transcript" | "summary" | "review" | "carrierCharge"> & {
  hasReceipt:boolean;
  retryAt:number;
};
export interface Call {
  id: string; agentId: string; agentName: string; contactId: string; name: string; phone: string;
  direction: Direction; source: "test" | "campaign" | "lead"; outcome: Outcome; language: Language;
  duration: number; createdAt: string; simulated: true; campaignId?: string; summary: string;
  transcript: { speaker: "Agent" | "Contact"; text: string }[];
  previousCallId?: string;
  brief?: string;
  actions?: {type: "calendar" | "whatsapp" | "crm" | "transfer"; detail: string; simulated: true}[];
  webhook?: {payload: string; signature: string; delivered: false};
  intakeKey?: string;
  intakeFingerprint?: string;
  leadSource?: string;
  property?: PropertyProject;
  propertyDetails?: PropertyLeadDetails;
}
export interface Campaign {
  id: string; name: string; agentId: string; agentName: string; status: "draft" | "running" | "paused" | "completed";
  contactIds: string[]; pending: string[]; channels: number; createdAt: string; completed: number;
  startHour: number; endHour: number; skipRecentDays: number;
  days?: number[]; holidays?: string[];
  variables?: Record<string, Record<string,string>>;
  retryDelays?: number[];
  retrySchedule?: {contactId:string; dueAt:string; attempt:number}[];
  pauseReason?: string;
}
export interface CallbackLead {
  id:string;
  agentId:string;
  name:string;
  phone:string;
  source:string;
  permissionAt:string;
  automatic:boolean;
  keyHash?:string;
  callStatus?:LiveCall["status"];
}
export interface Workspace {
  profile: Profile; agents: Agent[]; contacts: Contact[]; calls: Call[]; campaigns: Campaign[]; leadSecret: string;
  liveCalls?: LiveCall[];
  callbackLeads?: CallbackLead[];
  liveRecipients?: {numbers:string[]; proof:string};
  propertyFollowUps?: PropertyFollowUp[];
  propertyVisitSlots?: PropertyVisitSlot[];
  propertyIntakeReceipts?: PropertyIntakeReceipt[];
  shop?:ShopProfile;
  shopRequests?:ShopRequest[];
  shopEmailAlertsSince?:string;
  shopEmailAlertBinding?:string;
}
export interface ContactInput { name: string; phone: string; variables?:Record<string,string> }
export type Command =
  | { type: "agent.save"; id?: string; name: string; language: Language; voice: string; brief: string; property?: PropertyProject|null; useShopFacts?:boolean; product?:ProductFacts|null; roomTone?:RoomTone }
  | { type: "agent.delete" | "campaign.start" | "campaign.step" | "campaign.pause" | "campaign.retry"; id: string }
  | { type: "contact.add"; name: string; phone: string }
  | { type: "contact.dnd"; id: string; dnd: boolean }
  | { type: "campaign.create"; name: string; agentId: string; contacts: ContactInput[]; channels?: number; startHour?: number; endHour?: number; skipRecentDays?: number; days?:number[]; holidays?:string[]; retryDelays?:number[] }
  | { type: "campaign.edit"; id: string; name?: string; channels?: number; startHour?: number; endHour?: number; days?:number[]; holidays?:string[]; retryDelays?:number[] }
  | { type: "call.test"; agentId: string; name: string; phone: string; direction: Direction; scenario?: Outcome }
  | { type: "visit.slot.add"; agentId:string; startsAt:string }
  | { type: "visit.slot.remove"; id:string }
  | { type: "followup.update"; id:string; status:PropertyFollowUpStatus; visitSlotId?:string; callbackAt?:string }
  | { type: "shop.save"; shop:ShopProfile; baseline?:ShopProfile|null }
  | { type: "shop.practice"; scenario:ShopScenario }
  | { type: "shop.request.add"; name:string; phone:string; request:string; dueAt?:string; permissionToCall:boolean; permissionToMessage:boolean }
  | { type: "shop.request.update"; id:string; status:ShopRequestStatus; dueAt?:string; version?:number }
  | { type: "shop.alert.read"; id:string; version?:number }
  | { type: "profile.save"; name: string }
  | { type: "integration.rotate" };
