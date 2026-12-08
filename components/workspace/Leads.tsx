"use client";
import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { ArrowUpRight, Zap } from "lucide-react";
import type { Outcome } from "../../lib/types";
import { messageOf } from "./http";
import { Button, Empty, Heading, InlineLink, outcomeLabel, timeStamp, type PanelProps } from "./ui";

type Intake = {callId:string; contactId:string; outcome:Outcome};
type LeadInput={name:string;phone:string;variables?:Record<string,string>};
type PropertyEnquiryInput=LeadInput & {mode:"property-enquiry";source:string;permissionToCall:boolean};
async function postLead<T>(agentId:string,secret:string,key:string,body:LeadInput | PropertyEnquiryInput):Promise<T> {
  const r = await fetch("/api/leads/" + encodeURIComponent(agentId), {
    method:"POST", headers:{"Content-Type":"application/json","X-Lead-Secret":secret,"Idempotency-Key":key}, body:JSON.stringify(body),
  });
  const response = await r.json().catch(()=>({}));
  if (!r.ok) throw new Error(response.error || "Unable to submit this lead. Try again.");
  return response as T;
}
export function submitLead(agentId:string,secret:string,key:string,body:LeadInput) {
  return postLead<Intake>(agentId,secret,key,body);
}
export function Leads({data}:PanelProps) {
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [agentId,setAgentId]=useState(data.agents[0]?.id || "");
  const [practice,setPractice]=useState(false);
  const agents=practice ? data.agents : data.agents.filter(agent=>agent.property);
  const selectedAgent=agents.find(agent=>agent.id===agentId) ?? agents[0];
  const retry = useRef({fields:"",key:""});
  const leadCalls = data.calls.filter(c => c.source === "lead").sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
  const enquiryCount=(data.propertyFollowUps ?? []).filter(row=>row.source==="enquiry").length;
  function chooseMode(next:boolean) {
    setPractice(next);
    setError("");
  }
  async function save(e:FormEvent<HTMLFormElement>) {
    e.preventDefault(); if (busy) return;
    const f = new FormData(e.currentTarget);
    const agent=String(f.get("agent"));
    const contact={name:String(f.get("name")),phone:String(f.get("phone"))};
    const source=String(f.get("source"));
    const body = { ...contact, variables:{source} };
    const enquiry:PropertyEnquiryInput={...contact,source,mode:"property-enquiry",permissionToCall:f.get("permissionToCall")==="on"};
    const toInbox=!practice;
    const fields = JSON.stringify([agent,toInbox ? enquiry : body]);
    if (fields !== retry.current.fields) retry.current = {fields,key:crypto.randomUUID()};
    setBusy(true);setError("");
    try {
      if (toInbox) {
        await postLead<{followUpId:string}>(agent,data.leadSecret,retry.current.key,enquiry);
        window.location.assign("/workspace/follow-ups?mode=real");
        return;
      }
      const result = await submitLead(agent,data.leadSecret,retry.current.key,body);
      window.location.assign("/workspace/calls?call=" + encodeURIComponent(result.callId));
    } catch (err) {setError(messageOf(err));setBusy(false);}
  }
  return <><Heading title="Instant leads" detail="Save customer enquiries and review requests that need a follow-up."/>
  <div className="bd-box"><div className="bd-tools" role="group" aria-label="Lead activity type">
    <button type="button" aria-pressed={!practice} className={`bd-btn ${practice ? "bd-secondary" : "bd-primary"}`} disabled={busy} onClick={()=>chooseMode(false)}>Customer enquiries</button>
    <button type="button" aria-pressed={practice} className={`bd-btn ${practice ? "bd-primary" : "bd-secondary"}`} disabled={busy} onClick={()=>chooseMode(true)}>Practice leads</button>
  </div></div>
  <div className="bd-settings bd-pad-top"><section className="bd-box bd-padded"><h2>{practice ? "Run a practice lead" : "Save a property enquiry"}</h2>
  {selectedAgent ? <form key={String(practice)} className="bd-form" onSubmit={save}>
    <label>Voice agent<select name="agent" value={selectedAgent.id} onChange={event=>setAgentId(event.target.value)}>{agents.map(a=><option value={a.id} key={a.id}>{a.name}</option>)}</select></label>
    <label>Contact name<input name="name" required maxLength={100} placeholder="e.g. Asha Mehta"/></label>
    <label>Phone number<input name="phone" type="tel" required maxLength={35} placeholder="+91 90000 00000"/></label>
    <label>Lead source<select name="source">{["Website form","Lead ad","Google Sheets","CRM","Manual entry"].map(source=><option key={source}>{source}</option>)}</select></label>
    {!practice ? <>
      <label className="bd-live-confirm"><input type="checkbox" name="permissionToCall" required/>The person agreed to receive a callback.</label>
      <p className="bd-form-note">Your team can open this enquiry in Follow-ups. Saving it does not place a call.</p>
    </> : <p className="bd-form-note">Use fictional details to see how an enquiry goes through a practice call.</p>}
    {error && <div className="bd-alert" role="alert">{error}</div>}
    <div><Button busy={busy} type="submit"><Zap size={15}/>{practice ? "Submit test lead" : "Save property enquiry"}</Button></div>
  </form> : practice ? <Empty title="Choose an agent to practise with" detail="Create a voice agent before running your first practice lead." action={<InlineLink href="/workspace/agents?new=1">Create a voice agent</InlineLink>}/> :
    <Empty title="Save a customer request" detail="Use My shop for day-to-day customer messages and callback requests." action={<InlineLink href="/workspace/shop">Open My shop</InlineLink>}/>}
  </section><section className="bd-box"><div className="bd-box-title"><h2>{practice ? "Practice lead activity" : "Property enquiries"}</h2><span className="bd-count">{practice ? leadCalls.length : enquiryCount} received</span></div>
    {practice ? (leadCalls.length ? leadCalls.map(c => <Link className="bd-activity-row" href={"/workspace/calls?call="+c.id} key={c.id}><span className="bd-avatar"><ArrowUpRight size={15}/></span><span><b>{c.name}</b><small>{c.leadSource || "API intake"} · {c.agentName}</small><small>{timeStamp(c.createdAt)}</small></span><span className={"bd-pill "+c.outcome}>{outcomeLabel[c.outcome]}</span></Link>) : <div className="bd-subempty"><Zap size={22}/><p>Practice leads will appear here.</p></div>) :
      <div className="bd-subempty"><Zap size={22}/><p>{enquiryCount ? "Review saved enquiries and their status in Follow-ups." : "Saved property enquiries will appear in Follow-ups."}</p><InlineLink href="/workspace/follow-ups?mode=real">Open property follow-ups</InlineLink></div>}
  </section></div>
  <div className="bd-pad-top"><InlineLink href="/workspace/settings">Connect a lead source through the API</InlineLink></div></>;
}
