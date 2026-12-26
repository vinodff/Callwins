import type { HostedJob } from "./hosted-store";
import type { JobInput } from "./gateway-protocol";
import { lookupKnowledge } from "./knowledge";
import { knowledgeEnabled } from "./knowledge-store";
import { emptyKnowledge } from "./knowledge-policy";
import { answerKnowledge } from "./knowledge-search";
import { hostedResultTarget } from "./workspace";

// A job key alone isn't authority to read a customer's documents. Bind the
// recipient, agent and job to the signed result grant on the server.
export function hostedLookup(job:Pick<HostedJob,"input"|"request_key">) {
  const input=JSON.parse(job.input) as JobInput & {resultToken?:string};
  const product=input.product;
  if (!product) return;
  if (!knowledgeEnabled()) return async (question:string)=>answerKnowledge(emptyKnowledge(),product,question,true);
  const target=hostedResultTarget(input.resultToken,job.request_key,input.phone,input.agentId);
  if (!target) return async (question:string)=>answerKnowledge(emptyKnowledge(),product,question,true);
  return (question:string)=>lookupKnowledge(target.owner,target.agentId,product,question);
}
