import type { NextRequest } from "next/server";
import { ApiError, field } from "../../../lib/domain";
import { body, json } from "../../../lib/http";
import { withLiveWorkspace } from "../../../lib-live/request";
import { changeDocument, decideKnowledge, indexDocument, restoreKnowledge } from "../../../lib-live/knowledge-policy";
import { readKnowledge, saveKnowledge } from "../../../lib-live/knowledge-store";
import { loadKnowledgePage, refreshKnowledge } from "../../../lib-live/knowledge-website";

export const runtime="nodejs";
function handle(req:NextRequest) {
  return withLiveWorkspace(req,async({actor,read})=>{
    const agent=field(req.nextUrl.searchParams.get("agent"),"Agent",96);
    const workspace=await read();
    if (workspace.profile.id!==actor.id || !workspace.agents.find(a=>a.id===agent)?.product)
      throw new ApiError("Save this product agent before adding knowledge.",404);
    const k=await readKnowledge(actor.id,agent);
    if (req.method==="GET") return json(k);
    const input=await body(req);
    if (input.revision!==k.revision) throw new ApiError("Knowledge changed. Refresh before saving or reviewing.",409);
    switch (input.action) {
      case "document": {
        const doc=indexDocument("document",field(input.source,"Document name",120),field(input.text,"Document",48_000,10));
        changeDocument(k,doc.id,doc);
        break;
      }
      case "website": {
        const doc=await loadKnowledgePage(field(input.source,"Website",2048));
        changeDocument(k,doc.id,doc);
        break;
      }
      case "sync": await refreshKnowledge(k,undefined,Date.now(),field(input.id,"Source",64)); break;
      case "remove": changeDocument(k,field(input.id,"Source",64)); break;
      case "approve":
      case "reject": decideKnowledge(k,input.topic,input.action,input.answer); break;
      case "restore": restoreKnowledge(k,input.topic); break;
      default: throw new ApiError("Choose a knowledge action.");
    }
    return json(await saveKnowledge(actor.id,agent,k));
  });
}
export {handle as GET,handle as POST};
