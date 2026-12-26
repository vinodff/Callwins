"use client";
import { Cable, PhoneIncoming, Radio } from "lucide-react";
import type { ReactNode } from "react";
import { Button, Heading, InlineLink, timeStamp, type PanelProps } from "@/components/workspace/ui";
import { destinations } from "@/lib-extra/sandbox-options";
import { ConvoWinsPanel } from "./ConvoWinsPanel";
import { useSandbox } from "./useSandbox";
import "./extra.css";

export function Connections({data,mutate,busy:workspaceBusy,phoneNumbers}:PanelProps & {phoneNumbers?:ReactNode}) {
  const {state,error,feedback,busy,load,save}=useSandbox();
  return <><Heading title="Integrations" detail={phoneNumbers ? "Manage live call numbers and preview your integrations." : "Assign a test number and rehearse the handoff after a conversation."}/>
    {phoneNumbers && <ConvoWinsPanel/>}
    {phoneNumbers}
    <div className="tx-status">
      {error && <p role="alert">{error} <button className="bd-textlink" onClick={()=>void load()}>Reload details</button></p>}
      {feedback && <p role="status">{feedback}</p>}
      {!state && !error && <p role="status">Loading integrations…</p>}
    </div>
    {state && <>
      <div className="tx-columns">
        <section className="bd-box bd-padded"><h2>Inbound test numbers</h2><p className="bd-muted">Assign a fictional number to an agent and run an incoming test call.</p>
          {data.agents.length ? <form className="bd-form" onSubmit={async e=>{
            e.preventDefault();
            await save({action:"number",agentId:new FormData(e.currentTarget).get("agent")},"Test number assigned.");
          }}><label>Voice agent<select name="agent">{data.agents.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label><div><Button type="submit" busy={busy}><PhoneIncoming size={16}/>Assign test number</Button></div></form> :
          <InlineLink href="/workspace/agents?new=1">Create a voice agent</InlineLink>}
          <ul className="tx-numbers">{state.numbers.map(n=>{
            const agent=data.agents.find(a=>a.id===n.agentId);
            return <li key={n.number}><div><strong>{n.number}</strong><small>{agent?.name || "Agent removed"}</small></div><div className="tx-actions">
              {agent && <Button secondary busy={workspaceBusy} onClick={()=>void mutate({type:"call.test",agentId:agent.id,name:"Test caller",phone:"+12025550199",direction:"inbound",scenario:"callback"},"Incoming test call saved to Conversations.")}>Simulate incoming call</Button>}
              <button className="bd-textlink" disabled={busy} onClick={()=>void save({action:"remove-number",number:n.number},"Test number removed.")}>Remove {n.number}</button>
            </div></li>;
          })}</ul>
        </section>
        <section className="bd-box bd-padded"><h2>Integration event preview</h2><p className="bd-muted">Add a simulated calendar, WhatsApp, CRM or transfer event to the workspace log.</p>
          {data.calls.length ? <form className="bd-form" onSubmit={async e=>{
            e.preventDefault();
            const form=new FormData(e.currentTarget);
            await save({action:"deliver",callId:form.get("call"),destination:form.get("destination")},"Preview saved to the event log.");
          }}><label>Conversation<select name="call">{data.calls.map(c=><option key={c.id} value={c.id}>{c.name} · {c.agentName} · {timeStamp(c.createdAt)}</option>)}</select></label>
          <label>Destination<select name="destination">{destinations.map(d=><option key={d}>{d}</option>)}</select></label>
          <div><Button type="submit" busy={busy}><Cable size={16}/>Log preview event</Button></div></form> :
          <InlineLink href="/workspace/agents">Run a test conversation</InlineLink>}
          <p><InlineLink href="/workspace/settings">Open lead intake settings</InlineLink></p>
        </section>
      </div>
      <section className="bd-box bd-padded tx-entries"><h2>Event log</h2>
        {state.deliveries.length ? state.deliveries.map(event=><div key={event.id}><span><Radio size={14}/> <strong>{event.destination} · simulated</strong><small>{event.detail}</small></span><InlineLink href={"/workspace/calls?call="+event.callId}>Conversation</InlineLink></div>) :
        <p className="bd-muted">Preview events will appear here.</p>}
      </section>
    </>}
  </>;
}
