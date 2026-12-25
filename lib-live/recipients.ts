import { createHmac, timingSafeEqual } from "node:crypto";
import { ApiError, phoneNumber } from "../lib/domain";
import { contactHasOptedOut } from "../lib/property";
import type { Workspace } from "../lib/types";

const indianNumber = /^\+91\d{10}$/;
const proofPattern = /^[a-f0-9]{64}$/;
const recipientLimit = 25;

export type WorkspaceChange = (transform:(workspace:Workspace)=>void | false)=>Promise<Workspace>;

export function fixedTestOperator(owner:string) {
  return !!owner && owner===process.env.CALLWINS_FIXED_TEST_OPERATOR_ID;
}

function recipientProof(owner:string, numbers:string[]) {
  const key = process.env.TAALPOST_LIVE_RECORD_KEY || process.env.TAALPOST_TELEPHONY_TOKEN;
  if (!key) throw new ApiError("Live calling is not configured.",503);
  return createHmac("sha256",key).update(JSON.stringify(["live-recipients-v1",owner,numbers])).digest("hex");
}

export function readRecipients(owner:string, workspace?:Workspace) {
  const saved = workspace?.liveRecipients;
  if (saved === undefined || fixedTestOperator(owner)) {
    const numbers = new Set<string>();
    for (const entry of (process.env.TAALPOST_LIVE_TEST_NUMBERS || "").split(",")) {
      if (!entry.trim()) continue;
      try {
        const number = phoneNumber(entry);
        if (indianNumber.test(number)) numbers.add(number);
      } catch {
        // Individual invalid deployment values do not disable well-formed recipients.
      }
    }
    // An expanded operator seed list must never expand a fixed pilot's access.
    return fixedTestOperator(owner) && numbers.size!==1 ? [] : [...numbers];
  }
  if (!saved || !Array.isArray(saved.numbers) || saved.numbers.some(number=>typeof number!=="string" || !indianNumber.test(number)) ||
      typeof saved.proof!=="string" || !proofPattern.test(saved.proof)) return [];

  // Persist an owner-scoped proof because a workspace owner can edit their raw Supabase JSON.
  // A bad proof cannot restore recipients that the operator removed from the seeded list.
  const valid = timingSafeEqual(Buffer.from(saved.proof,"hex"),Buffer.from(recipientProof(owner,saved.numbers),"hex"));
  return valid ? [...saved.numbers] : [];
}

export function ensureContactAllowsCalls(workspace:Workspace, phone:string) {
  if (contactHasOptedOut(workspace,phone)) {
    throw new ApiError("This contact is on your do-not-call list.",409);
  }
}

export async function changeRecipients(owner:string, input:Record<string,unknown>, update:WorkspaceChange) {
  if (fixedTestOperator(owner)) throw new ApiError("The pilot recipient is fixed by your administrator.",403);
  const {action} = input;
  if (action!=="add" && action!=="remove") throw new ApiError("Choose to add or remove a test number.");
  if (action==="add" && input.confirmed!==true) throw new ApiError("Confirm that you have permission to call this number.");
  const phone = phoneNumber(input.phone);
  if (!indianNumber.test(phone)) throw new ApiError("Enter a 10-digit Indian test number, with or without +91.");
  const state = await update(workspace=>{
    const current = readRecipients(owner,workspace);
    const exists = current.includes(phone);
    if (action==="add") {
      ensureContactAllowsCalls(workspace,phone);
      if (exists) return false;
      if (current.length>=recipientLimit) throw new ApiError(`You can keep up to ${recipientLimit} test numbers. Remove one before adding another.`,409);
    } else if (!exists) return false;
    const numbers = action==="add" ? [...current,phone] : current.filter(number=>number!==phone);
    workspace.liveRecipients = {numbers,proof:recipientProof(owner,numbers)};
  });
  return {numbers:readRecipients(owner,state),canManage:true,phone};
}
