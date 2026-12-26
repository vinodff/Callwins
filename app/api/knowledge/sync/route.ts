import { timingSafeEqual } from "node:crypto";
import { json, failed } from "../../../../lib/http";
import { dueKnowledge, knowledgeEnabled } from "../../../../lib-live/knowledge-store";
import { syncAgent } from "../../../../lib-live/knowledge-website";

export const runtime="nodejs";
export const maxDuration=300;
export async function GET(req:Request) {
  const secret=process.env.CRON_SECRET;
  if (!secret || secret.length<16) return json({error:"Knowledge sync is not configured."},503);
  const expected=Buffer.from("Bearer "+secret);
  const token=Buffer.from(req.headers.get("authorization")||"");
  if (token.length!==expected.length || !timingSafeEqual(token,expected)) return json({error:"Unauthorized."},401);
  if (!knowledgeEnabled()) return json({error:"Knowledge is disabled."},503);
  const until=Date.now()+240_000;
  let processed=0,failures=0;
  const attempted=new Set<string>();
  try {
    while (Date.now()<until) {
      const rows=(await dueKnowledge()).filter(row=>!attempted.has(row.owner+":"+row.agent));
      if (!rows.length) break;
      for (let i=0;i<rows.length && Date.now()<until;i+=4) {
        const chunk=rows.slice(i,i+4);
        const results=await Promise.allSettled(chunk.map(({owner,agent})=>{
          attempted.add(owner+":"+agent);
          return syncAgent(owner,agent);
        }));
        for (const result of results) {
          processed++;
          if (result.status==="rejected" || result.value>0) failures++;
        }
      }
    }
    const remaining=(await dueKnowledge()).length>0;
    return json({processed,failures,remaining},failures || remaining ? 503 : 200);
  } catch (error) { return failed(error); }
}
