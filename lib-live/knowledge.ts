import type { ProductFacts } from "../lib/product-facts";
import { emptyKnowledge, type KnowledgeResult } from "./knowledge-policy";
import { answerKnowledge } from "./knowledge-search";
import { knowledgeEnabled, readKnowledge } from "./knowledge-store";

export { commercialTopics, blockedKnowledgeQuestion, type KnowledgeResult } from "./knowledge-policy";

export async function lookupKnowledge(owner:string,agentId:string,product:ProductFacts,question:string):Promise<KnowledgeResult> {
  let timer:ReturnType<typeof setTimeout>|undefined;
  try {
    if (!knowledgeEnabled()) return answerKnowledge(emptyKnowledge(),product,question,true);
    const k=await Promise.race([
      readKnowledge(owner,agentId,true),
      new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new Error("Knowledge timeout")),1200);}),
    ]);
    if (!k.revision) return {product,revision:0,blocked:[],snippets:[]};
    return answerKnowledge(k,product,question);
  } catch {
    // A failed read is not proof of an empty knowledge base.
    console.warn("Knowledge unavailable. Protected answers withheld.");
    return answerKnowledge(emptyKnowledge(),product,question,true);
  } finally { clearTimeout(timer); }
}
