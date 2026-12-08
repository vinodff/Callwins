import { createHash, createHmac } from "node:crypto";
import type { ShopRequest, Workspace } from "../lib/types";

const emailPattern = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;
const hour = 60 * 60 * 1000;
// Resend keeps an idempotency key for 24 hours. Leave a margin for clock skew.
const retryWindow = 23 * hour;

function emailOwners(): Map<string, string> {
  let value: unknown;
  try { value = JSON.parse(process.env.CALLSWINS_OWNER_ALERT_EMAILS || "{}"); }
  catch { return new Map(); }
  if (!value || typeof value !== "object" || Array.isArray(value)) return new Map();
  return new Map(Object.entries(value).filter((entry): entry is [string, string] =>
    typeof entry[1] === "string" && emailPattern.test(entry[1]) && entry[1].length <= 254
  ).map(([id, email]) => [id, email.toLowerCase()]));
}

export function emailOwnerIds() { return Array.from(emailOwners().keys()); }

function deliveryConfig(ownerId: string) {
  const recipient = emailOwners().get(ownerId);
  const key = process.env.RESEND_API_KEY;
  const signingKey = process.env.CALLSWINS_ALERT_SIGNING_KEY;
  const from = process.env.CALLSWINS_ALERT_FROM || "";
  let origin: URL;
  try { origin = new URL(process.env.TAALPOST_PUBLIC_ORIGIN || ""); }
  catch { return null; }
  if (!recipient || !signingKey || signingKey.length < 32 || !emailPattern.test(from) || origin.protocol !== "https:" || origin.username || origin.password) return null;
  return {recipient, key, signingKey, from, url: new URL("/workspace/shop?view=missed-calls#missed-calls", origin).href};
}

function sign(key: string, parts: string[]) {
  return createHmac("sha256", key).update(JSON.stringify(parts)).digest("hex");
}

type Delivery = NonNullable<ReturnType<typeof deliveryConfig>>;
function binding(config: Delivery, ownerId: string, since: string) {
  return sign(config.signingKey, ["shop-email-opt-in", ownerId, config.recipient, since]);
}

function enabled(config: Delivery, ownerId: string, workspace: Workspace) {
  const since = workspace.shopEmailAlertsSince;
  return !!since && workspace.shopEmailAlertBinding === binding(config, ownerId, since);
}

export function emailPreference(ownerId: string, accountEmail: string, workspace: Workspace) {
  const config = deliveryConfig(ownerId);
  const available = !!config && config.recipient === accountEmail.toLowerCase();
  return { emailAvailable: available && !!config.key, emailAlerts: available && enabled(config, ownerId, workspace) };
}

export function setEmailPreference(ownerId: string, accountEmail: string, workspace: Workspace, receive: boolean) {
  if (!receive) {
    delete workspace.shopEmailAlertsSince;
    delete workspace.shopEmailAlertBinding;
    return;
  }
  const config = deliveryConfig(ownerId);
  if (!config?.key || config.recipient !== accountEmail.toLowerCase()) throw new Error("Owner delivery unavailable");
  if (enabled(config, ownerId, workspace)) return;
  workspace.shopEmailAlertsSince = new Date().toISOString();
  workspace.shopEmailAlertBinding = binding(config, ownerId, workspace.shopEmailAlertsSince);
}

function noticeProof(config: Delivery, ownerId: string, workspace: Workspace, row: ShopRequest) {
  return sign(config.signingKey, ["missed-call-email", ownerId, row.id, row.ownerAlertAt!, workspace.shopEmailAlertBinding!]);
}

export function attachMissedCallEmailNotice(ownerId: string, workspace: Workspace, row: ShopRequest) {
  const config = deliveryConfig(ownerId);
  if (!config || !row.ownerAlertAt || row.source !== "missed-call" || !enabled(config, ownerId, workspace)) return;
  row.emailNotice ??= {proof: noticeProof(config, ownerId, workspace, row)};
}

type Update = (apply: (state: Workspace) => void | false) => Promise<Workspace>;
type DeliveryJob = {id: string; proof: string};

export async function deliverOwnerAlerts(ownerId: string, update: Update, currentEmail: (owner: string) => Promise<string | null>, send: typeof fetch = fetch, now = Date.now()) {
  const config = deliveryConfig(ownerId);
  if (!config?.key) return {accepted: 0, failed: 0};
  const jobs: DeliveryJob[] = [];
  await update(workspace => {
    // The Supabase adapter can retry this transform against a newer workspace revision.
    jobs.length = 0;
    if (!enabled(config, ownerId, workspace)) return false;
    for (const row of workspace.shopRequests || []) {
      const notice = row.emailNotice;
      if (!notice || notice.acceptedAt || row.source !== "missed-call" || row.status !== "open" || row.alertReadAt || !row.ownerAlertAt) continue;
      const age = now - Date.parse(row.ownerAlertAt);
      if (!(age >= 0 && age < retryWindow) || (notice.nextAttemptAt && Date.parse(notice.nextAttemptAt) > now)) continue;
      if (notice.proof !== noticeProof(config, ownerId, workspace, row)) continue;
      notice.attempts = (notice.attempts || 0) + 1;
      // Persist a retry time before delivery so overlapping or interrupted workers resume safely.
      const delay = Math.min(15 * 60_000, 60_000 * 2 ** Math.min(notice.attempts - 1, 4));
      notice.nextAttemptAt = new Date(now + delay).toISOString();
      jobs.push({id: row.id, proof: notice.proof});
      if (jobs.length === 5) break;
    }
    if (!jobs.length) return false;
  });
  let accepted = 0;
  let failed = 0;
  for (const job of jobs) {
    try {
      if (await currentEmail(ownerId) !== config.recipient) continue;
      // Consent or the request may change while another message in the batch is sending.
      const state = await update(() => false);
      const row = state.shopRequests?.find(item => item.id === job.id);
      if (!enabled(config, ownerId, state) || row?.status !== "open" || row.alertReadAt ||
          row.emailNotice?.proof !== job.proof || row.emailNotice.acceptedAt) continue;
      const response = await send("https://api.resend.com/emails", {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(6000),
        headers: {"Authorization": "Bearer " + config.key, "Content-Type": "application/json",
          "Idempotency-Key": "shop-missed-call/" + createHash("sha256").update(job.proof).digest("hex")},
        body: JSON.stringify({from: config.from, to: [config.recipient], subject: "A missed call needs your attention",
          text: "Your shop assistant saved a missed call. Open My shop to see the request and available callback details.\n\n" + config.url})
      });
      if (!response.ok || typeof (await response.json()).id !== "string") { failed++; continue; }
      await update(workspace => {
        const notice = workspace.shopRequests?.find(row => row.id === job.id)?.emailNotice;
        if (!notice || notice.proof !== job.proof || notice.acceptedAt) return false;
        notice.acceptedAt = new Date(now).toISOString();
        delete notice.nextAttemptAt;
      });
      accepted++;
    } catch { failed++; }
  }
  return {accepted, failed};
}
