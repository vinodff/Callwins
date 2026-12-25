import { hostedGateway } from "../../../../lib-live/hosted-gateway";

export const runtime="nodejs";
export const maxDuration=300;
export const preferredRegion="bom1";

export async function GET(request:Request,context:{params:Promise<{path:string[]}>}) {
  return hostedGateway(request,(await context.params).path);
}
export { GET as POST };
