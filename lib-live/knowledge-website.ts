import { parse, type DefaultTreeAdapterTypes } from "parse5";
import { ApiError } from "../lib/domain";
import { localWorkspace } from "../lib/local";
import { remoteAdminRequest, remoteMode } from "../lib/remote";
import { readPublicWebsite, websiteUrl } from "../lib/website-pages";
import { changeDocument, indexDocument, type Knowledge } from "./knowledge-policy";
import { readKnowledge, saveKnowledge } from "./knowledge-store";

const excluded=new Set(["head","script","noscript","template","style","svg","iframe","object","canvas","nav","form","del","strike","s"]);
const blocks=new Set(["p","tr","li","div","section","article","h1","h2","h3","h4","h5","h6","br","blockquote","dt","dd","main","footer"]);
export function visibleKnowledge(html:string) {
  const text:string[]=[];
  function visit(node:DefaultTreeAdapterTypes.Node,depth:number) {
    if (depth>128) throw new ApiError("The website structure is too complex.");
    if (node.nodeName==="#text" && "value" in node) {
      text.push(node.value.replace(/\s+/gu," "));
      return;
    }
    if (!("childNodes" in node)) return;
    const tag=node.nodeName;
    if (excluded.has(tag)) return;
    if ("attrs" in node && node.attrs.some(({name,value})=>name==="hidden" ||
      (name==="aria-hidden" && value==="true") || (name==="style" && /display\s*:\s*none|visibility\s*:\s*hidden|line-through/i.test(value)) ||
      (name==="class" && /\b(?:line-through|sr-only|visually-hidden)\b/.test(value)))) return;
    if (blocks.has(tag)) text.push("\n");
    for (const child of node.childNodes) visit(child,depth+1);
    text.push(blocks.has(tag)?"\n":" ");
  }
  visit(parse(html),0);
  return text.join("").split(/\n+/u).map(line=>line.trim().replace(/\s+/gu," ")).filter(Boolean).join("\n");
}

export async function loadKnowledgePage(value:string,read=readPublicWebsite,now=Date.now()) {
  const url=websiteUrl(value);
  if (url.protocol!=="https:" || url.search) throw new ApiError("Use a public HTTPS page without query parameters.");
  // A scheduled refresh may only follow redirects within this explicitly
  // configured origin. The website reader pins a fresh public DNS result.
  const page=await read(url.href,{sameOrigin:url.origin});
  if (new URL(page.url).origin!==url.origin) throw new ApiError("Enter the canonical website URL.");
  return indexDocument("website",url.href,visibleKnowledge(page.html),now);
}

export async function refreshKnowledge(k:Knowledge,read=readPublicWebsite,now=Date.now(),id?:string) {
  const docs=k.documents.filter(d=>d.kind==="website" && (!id || d.id===id));
  if (!docs.length) throw new ApiError("No website page to synchronize.",404);
  const fetched=await Promise.allSettled(docs.map(d=>loadKnowledgePage(d.source,read,now)));
  let failures=0;
  fetched.forEach((result,i)=>{
    const doc=docs[i];
    if (result.status==="fulfilled") {
      try { changeDocument(k,doc.id,result.value); return; }
      catch { /* Preserve the last valid snapshot if the aggregate size limit was exceeded. */ }
    }
    failures++;
    doc.attempted=now;
    doc.error="Refresh failed. Last readable version retained. Check the page and retry.";
  });
  return failures;
}

async function hasAgent(owner:string,agent:string) {
  if (!remoteMode()) return localWorkspace(owner).agents.some(a=>a.id===agent && a.product);
  const res=await remoteAdminRequest("/rest/v1/workspaces?select=agents:data->agents&owner=eq."+encodeURIComponent(owner),"GET");
  if (!res.ok) throw new ApiError("Could not verify agent.",503);
  const agents=(await res.json())[0]?.agents;
  return Array.isArray(agents) && agents.some(a=>a?.id===agent && a.product);
}

export async function syncAgent(owner:string,agent:string) {
  const k=await readKnowledge(owner,agent);
  const today=new Date().setUTCHours(0,0,0,0);
  if (!k.documents.some(d=>d.kind==="website" && (d.attempted??d.checked)<today)) return 0;
  if (!await hasAgent(owner,agent)) {
    // Stop repeatedly fetching websites after an agent has been removed.
    for (const d of k.documents.filter(d=>d.kind==="website")) changeDocument(k,d.id);
    await saveKnowledge(owner,agent,k);
    return 0;
  }
  const failures=await refreshKnowledge(k);
  await saveKnowledge(owner,agent,k);
  return failures;
}
