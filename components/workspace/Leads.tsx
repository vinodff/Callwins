"use client";
import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { ArrowUpRight, Zap } from "lucide-react";
import type { Outcome } from "../../lib/types";
import { messageOf } from "./http";
import { Button, Empty, Heading, InlineLink, outcomeLabel, timeStamp, type PanelProps } from "./ui";

type Intake = {callId:string; contactId:string; outcome:Outcome};
export async function submitLead(agentId:string, secret:string, key:string, body:{name:string;phone:string;variables?:Record<string,string>}):Promise<Intake> {
  const r = await fetch("/api/leads/" + encodeURIComponent(agentId), {
    method:"POST", headers:{"Content-Type":"application/json","X-Lead-Secret":secret,"Idempotency-Key":key}, body:JSON.stringify(body),
  });
  const response = await r.json().catch(()=>({}));
  if (!r.ok) throw new Error(response.error || "Unable to submit this lead. Try again.");
  return response as Intake;
}
export function Leads({data}:PanelProps) {
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const retry = useRef({fields:"",key:""});
  const leadCalls = data.calls.filter(c => c.source === "lead").sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
  async function save(e:FormEvent<HTMLFormElement>) {
    e.preventDefault(); if (busy) return;
    const f = new FormData(e.currentTarget);
    const agent=String(f.get("agent"));
    const body = {name:String(f.get("name")),phone:String(f.get("phone")),variables:{source:String(f.get("source"))}};
    const fields = JSON.stringify([agent,body]);
    if (fields !== retry.current.fields) retry.current = {fields,key:crypto.randomUUID()};
    setBusy(true);setError("");
    try {
      const result = await submitLead(agent,data.leadSecret,retry.current.key,body);
      window.location.assign("/workspace/calls?call=" + encodeURIComponent(result.callId));
    } catch (err) {setError(messageOf(err));setBusy(false);}
  }
  return <><Heading title="Instant leads" detail="Route a new enquiry to a voice agent and review the simulated follow-up."/>
  <div className="bd-settings"><section className="bd-box bd-padded"><h2>Submit an enquiry</h2>
  {data.agents.length ? <form className="bd-form" onSubmit={save}>
    <label>Voice agent<select name="agent">{data.agents.map(a=><option value={a.id} key={a.id}>{a.name}</option>)}</select></label>
    <label>Contact name<input name="name" required maxLength={100} placeholder="e.g. Asha Mehta"/></label>
    <label>Phone number<input name="phone" type="tel" required maxLength={35} placeholder="+91 90000 00000"/></label>
    <label>Lead source<select name="source">{["Website form","Lead ad","Google Sheets","CRM","Manual entry"].map(source=><option key={source}>{source}</option>)}</select></label>
    {error && <div className="bd-alert" role="alert">{error}</div>}
    <div><Button busy={busy} type="submit"><Zap size={15}/>Submit test lead</Button></div>
  </form> : <Empty title="Choose who will follow up" detail="Create a voice agent before submitting your first enquiry." action={<InlineLink href="/workspace/agents?new=1">Create a voice agent</InlineLink>}/>}
  </section><section className="bd-box"><div className="bd-box-title"><h2>Lead activity</h2><span className="bd-count">{leadCalls.length} received</span></div>
    {leadCalls.length ? leadCalls.map(c => <Link className="bd-activity-row" href={"/workspace/calls?call="+c.id} key={c.id}><span className="bd-avatar"><ArrowUpRight size={15}/></span><span><b>{c.name}</b><small>{c.leadSource || "API intake"} · {c.agentName}</small><small>{timeStamp(c.createdAt)}</small></span><span className={"bd-pill "+c.outcome}>{outcomeLabel[c.outcome]}</span></Link>) : <div className="bd-subempty"><Zap size={22}/><p>Submitted enquiries will appear here.</p></div>}
  </section></div>
  <div className="bd-pad-top"><InlineLink href="/workspace/settings">Connect a lead source through the API</InlineLink></div></>;
}
