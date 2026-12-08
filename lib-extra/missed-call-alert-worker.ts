import { setTimeout as sleep } from "node:timers/promises";
import { inboundDestinationFor } from "../lib-live/inbound-store";
import { deliverOwnerAlerts, emailOwnerIds } from "../lib-live/missed-call-email";
import { localOwnerEmail, localUpdate } from "../lib/local";
import { remoteAdminUpdate, remoteMode, remoteOwnerEmail } from "../lib/remote";

const once = process.argv.includes("--once");
const stop = new AbortController();
process.on("SIGINT", () => stop.abort());
process.on("SIGTERM", () => stop.abort());

async function run() {
  const hosted = remoteMode();
  do {
    let failed = 0;
    for (const owner of emailOwnerIds()) {
      try {
        if (!inboundDestinationFor(owner)) continue;
        const result = await deliverOwnerAlerts(owner, async apply => hosted ? remoteAdminUpdate(owner, apply) : localUpdate(owner, apply),
          async id => hosted ? remoteOwnerEmail(id) : localOwnerEmail(id));
        failed += result.failed;
      } catch { failed++; }
    }
    if (failed) {
      console.error("Some missed-call email alerts could not be processed. Pending alerts will be retried.");
      if (once) process.exitCode = 1;
    }
    if (!once && !stop.signal.aborted) await sleep(15_000, undefined, {signal: stop.signal}).catch(() => {});
  } while (!once && !stop.signal.aborted);
}

void run().catch(() => { console.error("Missed-call alert processing stopped. Check the worker configuration."); process.exitCode = 1; });
