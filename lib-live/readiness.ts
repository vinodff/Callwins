import type { Workspace } from "../lib/types";
import { canManageLiveRecipients, gatewayUrl, liveCapabilities, type LiveOperator } from "./workspace";

export type LiveReadiness={status:"practice"|"reachable"|"unreachable";approvedRecipients:number;incomingConnected:false};

export async function checkLiveReadiness(actor:LiveOperator,read:()=>Promise<Workspace>,send:typeof fetch=fetch):Promise<LiveReadiness> {
  if (!canManageLiveRecipients(actor)) return {status:"practice",approvedRecipients:0,incomingConnected:false};
  const {numbers}=liveCapabilities(actor,await read());
  const result:LiveReadiness={status:"unreachable",approvedRecipients:numbers.length,incomingConnected:false};
  try {
    const url=gatewayUrl();
    if (!/\/jobs\/?$/.test(url.pathname)) return result;
    url.pathname=url.pathname.replace(/\/jobs\/?$/,"/health");
    const response=await send(url,{method:"GET",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(4500)});
    if (response.ok && response.headers.get("content-type")?.includes("application/json")) {
      const payload:unknown=await response.json();
      if (payload && typeof payload==="object" && "ok" in payload && payload.ok===true) result.status="reachable";
    }
  } catch { /* The existing pilot stays available for practice while its connection is down. */ }
  return result;
}
