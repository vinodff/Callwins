import { createInboundStore, hostedInboundBackend } from "./inbound-repository";
import { handleInboundVoice, inboundVoiceConfig } from "./inbound-voice";

const store = createInboundStore(hostedInboundBackend);
const functionPath = "/functions/v1/shop-incoming/";

export function receiveShopCall(request: Request) {
  const project = process.env.SUPABASE_URL;
  const config = inboundVoiceConfig(process.env.CALLSWINS_INBOUND_CALLBACK_BASE || (project ? new URL(functionPath, project).href : undefined));
  const path = new URL(request.url).pathname;
  // The edge gateway can strip /functions/v1 before handing the request to Deno.
  const mount = [functionPath, "/shop-incoming/"].find(prefix => path.startsWith(prefix));
  if (!mount) return new Response(null, {status:404});
  return handleInboundVoice(request, path.slice(mount.length).split("/"), store, config);
}
