export const languages = ["Hindi", "English", "Tamil", "Telugu", "Kannada", "Malayalam", "Marathi"] as const;
export type Language = (typeof languages)[number];
export const outcomes = ["interested", "callback", "declined", "no-answer"] as const;
export type Outcome = (typeof outcomes)[number];
export type Direction = "inbound" | "outbound";
export interface Profile { id: string; email: string; name: string }
export interface Agent { id: string; name: string; language: Language; voice: string; brief: string; createdAt: string }
export interface Contact { id: string; name: string; phone: string; createdAt: string; dnd: boolean; variables?: Record<string,string> }
export const carrierStatuses = ["queued","ringing","connected","completed","failed","no-answer","busy"] as const;
export type CarrierStatus = typeof carrierStatuses[number];
export interface LiveCallReview { summary:string; nextStep:string; outcome:"interested" | "callback" | "declined" | "unclear" }
export interface LiveCarrierCharge { amountMinor:number; currency:"INR" | "USD"; billableSeconds:number }
export interface LiveCall {
  id: string;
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
  carrierCharge?: LiveCarrierCharge;
  carrierChargeProof?: string;
  dispatchAttempt: string;
  dispatchLeaseUntil: number;
  gatewayId?: string;
  gatewayProof?: string;
}
export type LiveCallView = Pick<LiveCall, "id" | "agentId" | "agentName" | "language" | "name" | "phone" | "callerId" | "createdAt" | "status" | "duration" | "transcript" | "summary" | "review" | "carrierCharge"> & {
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
export interface Workspace {
  profile: Profile; agents: Agent[]; contacts: Contact[]; calls: Call[]; campaigns: Campaign[]; leadSecret: string;
  liveCalls?: LiveCall[];
  liveRecipients?: {numbers:string[]; proof:string};
}
export interface ContactInput { name: string; phone: string; variables?:Record<string,string> }
export type Command =
  | { type: "agent.save"; id?: string; name: string; language: Language; voice: string; brief: string }
  | { type: "agent.delete" | "campaign.start" | "campaign.step" | "campaign.pause" | "campaign.retry"; id: string }
  | { type: "contact.add"; name: string; phone: string }
  | { type: "contact.dnd"; id: string; dnd: boolean }
  | { type: "campaign.create"; name: string; agentId: string; contacts: ContactInput[]; channels?: number; startHour?: number; endHour?: number; skipRecentDays?: number; days?:number[]; holidays?:string[]; retryDelays?:number[] }
  | { type: "campaign.edit"; id: string; name?: string; channels?: number; startHour?: number; endHour?: number; days?:number[]; holidays?:string[]; retryDelays?:number[] }
  | { type: "call.test"; agentId: string; name: string; phone: string; direction: Direction; scenario?: Outcome }
  | { type: "profile.save"; name: string }
  | { type: "integration.rotate" };
