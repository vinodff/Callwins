import { handleInboundVoice } from "../../../../lib-live/inbound-voice";
import { findBoundInboundShop, getInboundShop, saveInboundRequest } from "../../../../lib-live/inbound-store";

export const runtime = "nodejs";

export async function POST(request: Request, context: { params: Promise<{ step: string[] }> }) {
  const { step } = await context.params;
  return handleInboundVoice(request, step, { findBoundInboundShop, getInboundShop, saveInboundRequest });
}
