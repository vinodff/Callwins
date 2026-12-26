import { createHash } from "node:crypto";
import { ApiError } from "../lib/domain";
import { remoteOwnerEmail } from "../lib/remote";
import { convoWins, requireConvoWins } from "./convowins";
import { fixedTestOperator, readRecipients } from "./recipients";

// Admin-provisioned, single-agent delegation. Neither workspace JSON nor a
// client-supplied sender identifier can create or expand this permission.
type Binding = {
  owner:string; agentId:string; phone:string; senderOwner:string;
  link:string; sender:string; website:string;
};
type Scope = {owner:string;agentId:string;phone:string};
const uuid=/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const disabled=()=>new ApiError("The pilot WhatsApp connection changed. Check Integrations.",409);
const prefix="pilot:";

function reference(b:Binding) {
  // Store a fingerprint in the caller's workspace, never the other owner's link.
  return prefix+createHash("sha256").update(JSON.stringify([
    b.owner,b.agentId,b.phone,b.senderOwner,b.link,b.sender,b.website,
  ])).digest("base64url");
}

function binding(owner:string):Binding|undefined {
  const raw=process.env.CALLWINS_PILOT_WHATSAPP;
  if (!raw || !fixedTestOperator(owner)) return;
  try {
    const b=JSON.parse(raw) as Binding;
    const recipients=readRecipients(owner);
    if (b.owner===owner && uuid.test(owner) && uuid.test(b.senderOwner) && b.senderOwner!==owner &&
        uuid.test(b.link) && typeof b.agentId==="string" && !!b.agentId && /^\d{4}$/.test(b.sender) &&
        recipients.length===1 && recipients[0]===b.phone && new URL(b.website).protocol==="https:") return b;
  } catch { /* A malformed server setting must never authorize a sender. */ }
  throw disabled();
}

async function verify(b:Binding) {
  const email=await remoteOwnerEmail(b.senderOwner);
  const operators=(process.env.TAALPOST_LIVE_OPERATOR_EMAILS ?? "").split(",").map(s=>s.trim().toLowerCase());
  if (!email || !operators.includes(email)) throw disabled();
  const info=await convoWins(b.senderOwner,{action:"status"});
  if (!info.connected || info.link!==b.link || info.website!==b.website || info.sender!==b.sender) throw disabled();
}

export async function pilotStatus(owner:string,agentId?:string) {
  const b=binding(owner);
  if (!b || (agentId!==undefined && b.agentId!==agentId)) return;
  await verify(b);
  // Never return the sending workspace's connection ID, messages or receipts.
  return {connected:true,agentId:b.agentId,sender:b.sender,recipient:b.phone.slice(-4),website:b.website};
}

// A prior grant can warn a client about an omitted choice, never authorize
// another call. A local client may lack the hosted binding.
export function needsPilotChoice(scope:Scope,calls:readonly {agentId:string;phone:string;followup?:{convoLink?:string}}[]) {
  if (!fixedTestOperator(scope.owner)) return false;
  const b=binding(scope.owner);
  return (b?.agentId===scope.agentId && b.phone===scope.phone) ||
    calls.some(c=>c.agentId===scope.agentId && c.phone===scope.phone && c.followup?.convoLink?.startsWith(prefix));
}

export async function requireCallLink(scope:Scope,website:unknown) {
  const b=binding(scope.owner);
  if (!b || scope.agentId!==b.agentId) return requireConvoWins(scope.owner,website);
  if (scope.phone!==b.phone || website!==b.website) throw disabled();
  await verify(b);
  return reference(b);
}

// Recheck the signed grant against live policy at confirmation. A disconnected
// or replaced link (or a removed delegation) invalidates calls already queued.
export async function resolveCallLink(scope:Scope,link:string,campaignId?:string) {
  if (!link.startsWith(prefix)) return {owner:scope.owner,link};
  const b=binding(scope.owner);
  if (!b || campaignId || scope.agentId!==b.agentId || scope.phone!==b.phone || link!==reference(b)) throw disabled();
  await verify(b);
  return {owner:b.senderOwner,link:b.link};
}
