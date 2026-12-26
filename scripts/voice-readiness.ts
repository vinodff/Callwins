// Run in the target server environment. All queries request zero rows.
// Never print credentials, URLs, phone numbers or workspace identifiers.
import { remoteAdminRequest, remoteMode } from "../lib/remote";
import { configFromEnv } from "../lib-live/gateway-protocol";
import { bridgeReady } from "../lib-live/convowins";
import { verifiedLines, transferEnabled } from "../lib-live/handoff-workspace";
import { officeTrack } from "../lib-live/room-tone";
import { knowledgeEnabled } from "../lib-live/knowledge-store";

function check(name:string,ok:boolean) {
  console.log(ok ? "OK  " : "HOLD",name);
  if (!ok) process.exitCode=1;
}
async function ready() {
  check("hosted database",remoteMode());
  if (remoteMode()) {
    for (const [table,columns] of [
      ["callwins_voice_jobs","id,request_key,media_claimed,media_restart"],
      ["callwins_knowledge","owner,agent,revision,data:data->runtime,next_sync"],
      ["callwins_voice_jobs","handoff"],
    ]) {
      const result=await remoteAdminRequest("/rest/v1/"+table+"?select="+columns+"&limit=0","GET").catch(()=>undefined);
      check(table+" ("+columns+")",!!result?.ok);
    }
  }
  let config;
  try {config=configFromEnv();} catch { /* report missing readiness without leaking configuration */ }
  check("voice gateway with Telugu voice and configured line",!!config?.enabledLanguages?.includes("Telugu"));
  check("hosted route and gateway origin",!!config && process.env.CALLWINS_HOSTED_VOICE==="true" &&
    process.env.TAALPOST_TELEPHONY_URL===config.origin+"/api/voice/jobs");
  check("office sample",!!officeTrack());
  check("knowledge enabled",knowledgeEnabled());
  check("scheduled refresh authorization",(process.env.CRON_SECRET?.length ?? 0)>=16);
  check("WhatsApp signed bridge setting",bridgeReady());
  const [owner,agent]=process.argv.slice(2);
  if (owner && agent) check("verified team line for requested agent",verifiedLines(owner,agent).length>0);
  else check("owner and agent supplied for staff verification",false);
  console.log("Transfer switch",transferEnabled() ? "on" : "off");
  console.log("Manual gates remain for sender, templates, delivery, two carrier legs, listening votes and live latency.");
}
void ready().catch(()=>{console.error("Preflight incomplete.");process.exitCode=1;});
