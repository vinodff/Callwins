import { randomUUID } from "node:crypto";
import { ApiError, record } from "@/lib/domain";
import type { Workspace } from "@/lib/types";
import { destinations } from "./sandbox-options";
type Destination = typeof destinations[number];
type Entry = {id:string; amount:number; date:string};
type Delivery = {id:string; callId:string; destination:Destination; createdAt:string; detail:string; simulated:true};
export type Sandbox = {
  topups:Entry[];
  channels:number;
  tier:"Standard"|"Premium";
  numbers:{number:string; agentId:string}[];
  deliveries:Delivery[];
};
type WorkspaceWithSandbox = Workspace & {sandbox?:Sandbox};

export function getSandbox(workspace:WorkspaceWithSandbox):Sandbox {
  return workspace.sandbox ?? {topups:[], channels:1,tier:"Standard",numbers:[],deliveries:[]};
}

export function updateSandbox(workspace:WorkspaceWithSandbox, raw:unknown):void {
  const input = record(raw);
  const state = getSandbox(workspace);
  if (input.action === "topup") {
    const {id, amount}=input;
    if(typeof id !== "string" || !/^[a-f0-9-]{36}$/i.test(id) || typeof amount !== "number" || !Number.isInteger(amount) || amount < 10 || amount > 10000) throw new ApiError("Enter a top-up between 10 and 10,000 whole test credits.");
    const previous = state.topups.find(entry => entry.id === id);
    if(previous && previous.amount !== amount) throw new ApiError("This request was already used for a different amount.",409);
    if(!previous) {
      if(state.topups.length >= 250) throw new ApiError("The test wallet has reached its entry limit.",409);
      state.topups.push({id,amount,date:new Date().toISOString()});
    }
  } else if(input.action === "rate") {
    const {channels, tier}=input;
    if(typeof channels !== "number" || !Number.isInteger(channels) || channels < 1 || channels > 25 || (tier !== "Standard" && tier !== "Premium")) throw new ApiError("Choose a voice tier and between 1 and 25 channels.");
    state.channels=channels;
    state.tier=tier;
  } else if(input.action === "number") {
    const agent=workspace.agents.find(a=>a.id === input.agentId);
    if(!agent) throw new ApiError("Choose a voice agent.");
    if(state.numbers.length >= 10) throw new ApiError("This test number list is full.",409);
    if(state.numbers.some(n=>n.agentId===agent.id)) throw new ApiError("That agent already has a test number.",409);
    const used=new Set(state.numbers.map(n=>n.number));
    const number=Array.from({length:10},(_,i)=>"+120255501"+String(i).padStart(2,"0")).find(n=>!used.has(n));
    if(!number) throw new ApiError("All available test numbers are assigned.",409);
    state.numbers.push({number,agentId:agent.id});
  } else if(input.action === "remove-number") {
    state.numbers=state.numbers.filter(n=>n.number!==input.number);
  } else if(input.action === "deliver") {
    const call=workspace.calls.find(c=>c.id===input.callId);
    const destination=destinations.find(d=>d===input.destination);
    if(!call || !destination) throw new ApiError("Choose a conversation and an integration.");
    const key = {"Calendar":"calendar", "WhatsApp":"whatsapp", "CRM":"crm", "Call transfer":"transfer"}[destination];
    const detail=call.actions?.find(a=>a.type===key)?.detail;
    state.deliveries.unshift({id:randomUUID(),callId:call.id,destination,createdAt:new Date().toISOString(),detail: detail || call.summary,simulated:true});
    state.deliveries=state.deliveries.slice(0,100);
  } else throw new ApiError("Unknown simulation action.");
  workspace.sandbox=state;
}
