import { ArrowRight, BookOpenText, Cable } from "lucide-react";
import Link from "next/link";
import { flows, guides } from "@/lib/catalog";
import { Intro, IndexCards } from "./Elements";

const definitions = [
  ["Agent brief","The instructions for a voice agent, including its role, questions and intended outcome."],
  ["Channel","Capacity for one concurrent call. A campaign can use several channels to work through a list."],
  ["Connected minute","A minute spent speaking after a call connects. The pricing estimator uses this value."],
  ["Outcome","A structured result such as interested, callback, declined or no answer."],
  ["Inbound call","A conversation initiated by the customer. An inbound test rehearses that direction."],
  ["Intake endpoint","An authenticated HTTP address through which another application submits a lead."],
  ["Transcript","The speaker-by-speaker text of a conversation. Test calls produce a simulated transcript."],
  ["Webhook","An event payload that represents an outcome for another application."],
];
export function Resources({path, id}: {path:string;id?:string}) {
  if(path === "resources" || path === "blog") return <><Intro tag="Field guides" title="Put your workspace to work." description="Short guides for setting up an agent, organising contacts and following up on call outcomes."/><IndexCards items={guides.map(g=>["/resources/"+g.slug,g.name,g.intro])}/><IndexCards items={ [["/glossary","Voice glossary","Definitions for the terms used throughout the workspace."],["/compare","Compare workflows","Choose between intake, a campaign and inbound reception."],["/docs","Developer guide","Send your first authenticated lead."]] }/></>;
  if(id) {
    const g=guides.find(x=>x.slug===id)!;
    return <><Intro tag={g.category} title={g.name+"."} description={g.intro}/><div className="mk-article">{g.steps.map(([title,text])=><section key={title}><h2>{title}</h2><p>{text}</p></section>)}<Link className="mk-link" href="/resources">All guides <BookOpenText size={16}/></Link></div></>;
  }
  if(path === "glossary") return <><Intro tag="Glossary" title="Calling terms, explained." description="A quick reference for the words you’ll see in your workspace."/><dl className="mk-glossary">{definitions.map(([term,desc])=><div key={term}><dt>{term}</dt><dd>{desc}</dd></div>)}</dl></>;
  if(path === "compare") return <><Intro tag="Compare workflows" title="Three ways to start a conversation." description="The right workflow depends on where the contact comes from and who starts the call."/><IndexCards items={Object.entries(flows).map(([key,f])=>["/product/"+key,f.title,f.description])}/></>;
  return <><Intro tag="Developer guide" title="Send a lead to your agent." description="Submit a contact from your own form or CRM. CallsWins returns a simulated outcome that you can also open in the workspace."/><article className="mk-article"><Cable/><h2>Lead intake API</h2><p>Create an agent, then copy its intake URL and your workspace secret from Settings. Keep the secret on your server. Send an Idempotency-Key when your system may retry the same enquiry.</p><pre>{'POST /api/leads/{agentId}\nContent-Type: application/json\nX-Lead-Secret: YOUR_SECRET\nIdempotency-Key: enquiry-1234\n\n{\n  "name": "Test contact",\n  "phone": "+12025550101"\n}'}</pre><h2>Read the result</h2><p>A successful request returns HTTP 202 with a call ID, contact ID, outcome and a simulation flag. Open the record in Conversations. Correct validation errors before retrying.</p><pre>{'{\n  "simulated": true,\n  "callId": "…",\n  "contactId": "…",\n  "outcome": "callback"\n}'}</pre><Link className="mk-link" href="/workspace/settings">Open workspace settings <ArrowRight size={16}/></Link></article></>;
}
