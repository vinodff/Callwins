"use client";

import { useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { CalendarPlus, Plus } from "lucide-react";
import type { PropertyFollowUp, PropertyVisitSlot } from "../../lib/types";
import { Button, Empty, Heading, InlineLink, Modal, type PanelProps } from "./ui";
import styles from "./PropertyWorkspace.module.css";

const stages = {
  open:"Needs follow-up", callback:"Callback planned", booked:"Visit booked", attended:"Visit attended", closed:"Closed",
} as const;
type Stage = keyof typeof stages;
type Source = PropertyFollowUp["source"];
type Mode = "practice" | "real";

function modeFor(source:Source):Mode {
  return source==="practice" ? "practice" : "real";
}

const timeInIndia = new Intl.DateTimeFormat("en-IN",{
  day:"numeric",month:"short",year:"numeric",hour:"numeric",minute:"2-digit",timeZone:"Asia/Kolkata",
});

function dateLabel(value:string) {
  const millis=Date.parse(value);
  return Number.isFinite(millis) ? `${timeInIndia.format(millis)} IST` : "Time unavailable";
}

function isoFromIndiaTime(value:string) {
  const time=Date.parse(`${value}+05:30`);
  return Number.isFinite(time) ? new Date(time).toISOString() : undefined;
}

function indiaTimeInput(value?:string) {
  const time=Date.parse(value || "");
  return Number.isFinite(time) ? new Date(time+19800000).toISOString().slice(0,16) : "";
}

function futureSlot(slot:PropertyVisitSlot) {
  return Date.parse(slot.startsAt)>Date.now();
}

function matchingSlot(slot:PropertyVisitSlot,row:PropertyFollowUp) {
  return slot.agentId===row.agentId && (!slot.projectName || slot.projectName===row.projectName) &&
    (!slot.projectLocation || slot.projectLocation===row.projectLocation);
}

export function FollowUps({data,mutate,busy}:PanelProps) {
  const tasks=data.propertyFollowUps ?? [];
  const agents=data.agents.filter(agent=>agent.property);
  const slots=(data.propertyVisitSlots ?? []).filter(futureSlot).sort((a,b)=>a.startsAt.localeCompare(b.startsAt));
  const requestedMode=useSearchParams().get("mode");
  const mode:Mode=requestedMode==="real" || requestedMode==="practice" ? requestedMode : tasks.some(row=>modeFor(row.source)==="real") ? "real" : "practice";
  const [editing,setEditing]=useState<string|null>(null);
  const [adding,setAdding]=useState(false);
  const [visible,setVisible]=useState(20);
  const selected=tasks.find(row=>row.id===editing);
  const rows=tasks.filter(row=>modeFor(row.source)===mode);
  const enquiries=mode==="real" ? rows.filter(row=>row.enquiryAt || row.source==="enquiry") : [];
  const attendedEnquiries=enquiries.filter(row=>row.status==="attended").length;
  const holds={practice:new Map<string,string>(),real:new Map<string,string>()};
  const protectedSlots=new Set<string>();
  for (const task of tasks) {
    if (!task.visitSlotId) continue;
    const scope=modeFor(task.source);
    if (task.status==="booked" || task.status==="attended") holds[scope].set(task.visitSlotId,task.id);
    if (scope==="real" && task.status==="booked") protectedSlots.add(task.visitSlotId);
  }
  const counts=[
    ["Need follow-up",rows.filter(row=>row.status==="open" || row.status==="callback").length],
    ["Visits booked",rows.filter(row=>row.status==="booked" || row.status==="attended").length],
    ["Visits attended",rows.filter(row=>row.status==="attended").length],
  ] as const;

  function changeMode(next:Mode) {
    const url=new URL(window.location.href);
    url.searchParams.set("mode",next);
    window.history.replaceState(null,"",url);
    setVisible(20);
  }

  async function addSlot(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form=new FormData(event.currentTarget);
    const startsAt=isoFromIndiaTime(String(form.get("startsAt")));
    if (!startsAt) return;
    if (await mutate({type:"visit.slot.add",agentId:String(form.get("agentId")),startsAt},"Visit slot added.")) setAdding(false);
  }

  return <>
    <Heading title="Property follow-ups" detail="Review what buyers asked for, plan callbacks, and reserve site visits in CallsWins.">
      <Button disabled={!agents.length} onClick={()=>setAdding(true)}><CalendarPlus size={16} aria-hidden="true"/>Add visit slot</Button>
    </Heading>
    <div className={styles.mode} role="group" aria-label="Call results to show">
      <button type="button" aria-pressed={mode==="practice"} onClick={()=>changeMode("practice")}>Practice</button>
      <button type="button" aria-pressed={mode==="real"} onClick={()=>changeMode("real")}>Enquiries and live tests</button>
      {mode==="real" && <InlineLink href="/workspace/usage">View calling costs</InlineLink>}
    </div>
    <dl className={styles.stats} aria-label={mode==="practice" ? "Practice results" : "Enquiry and live test results"}>
      {counts.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
    {enquiries.length>0 && <p className="bd-form-note">Buyers attended a visit for {attendedEnquiries} of {enquiries.length} consented {enquiries.length===1 ? "enquiry" : "enquiries"} ({Math.round(attendedEnquiries*100/enquiries.length)} per 100).</p>}
    <section className={styles.inbox} aria-labelledby="follow-up-inbox-title">
      <h2 id="follow-up-inbox-title" className={styles.inboxTitle}>Follow-up inbox</h2>
      {rows.length ? rows.slice(0,visible).map(row=><FollowUpCard key={row.id} row={row} open={()=>setEditing(row.id)}/>) :
        <Empty title={mode==="practice" ? "No practice follow-ups yet" : "No real follow-ups yet"}
          detail={mode==="practice" ? "Create a property agent and run an interested or callback practice call to see its result here." : "Save a property enquiry or review an approved live property test to see follow-up details here."}
          action={<InlineLink href={agents.length ? "/workspace/agents" : "/workspace/agents?property=1"}>{agents.length ? "Open property agents" : "Create a property agent"}</InlineLink>}/>}
      {rows.length>visible && <div><Button secondary onClick={()=>setVisible(value=>value+20)}>Show more follow-ups</Button></div>}
    </section>
    <section className={`bd-box ${styles.availability}`} aria-labelledby="visit-slots-title">
      <div><h2 id="visit-slots-title">Visit slots</h2><p className="bd-form-note">Each visit lasts 30 minutes. Times are in India Standard Time. Practice bookings use a separate set of reservations.</p></div>
      {slots.length ? <ul className={styles.slots}>{slots.map(slot=>{
        const holder=holds[mode].has(slot.id);
        const project=slot.projectName || agents.find(agent=>agent.id===slot.agentId)?.property?.name || "Property project";
        return <li key={slot.id}>
          <div><b>{dateLabel(slot.startsAt)}</b><span>{project} · {holder ? "Reserved" : "Available"}</span></div>
          {!protectedSlots.has(slot.id) && <button className={styles.action} type="button" disabled={busy} aria-label={`Remove ${project} visit slot at ${dateLabel(slot.startsAt)}`} onClick={()=>void mutate({type:"visit.slot.remove",id:slot.id},"Visit slot removed.")}>Remove</button>}
        </li>;
      })}</ul> : <p className="bd-form-note">Add a time your team can show a property before you reserve a visit.</p>}
    </section>
    {adding && <Modal title="Add visit slot" close={()=>{if (!busy) setAdding(false);}}>
      <form className="bd-form" onSubmit={addSlot}>
        <label>Property agent<select name="agentId" required defaultValue={agents[0]?.id}>{agents.map(agent=><option key={agent.id} value={agent.id}>{agent.property?.name} · {agent.name}</option>)}</select></label>
        <label>Visit time (IST)<input name="startsAt" type="datetime-local" required/></label>
        <p className="bd-form-note">Choose a 30-minute slot when someone is available to show the property.</p>
        <div className="bd-actions"><Button secondary onClick={()=>setAdding(false)} disabled={busy}>Cancel</Button><Button type="submit" busy={busy}><Plus size={16} aria-hidden="true"/>Save visit slot</Button></div>
      </form>
    </Modal>}
    {selected && <FollowUpEditor key={selected.id} row={selected} slots={slots.filter(slot=>{
      const holder=holds[modeFor(selected.source)].get(slot.id);
      return matchingSlot(slot,selected) && (!holder || holder===selected.id);
    })}
      mutate={mutate} busy={busy} close={()=>setEditing(null)}/>}
  </>;
}

function FollowUpCard({row,open}:{row:PropertyFollowUp;open:()=>void}) {
  const fields=[
    ["Budget",row.details?.budget], ["Preferred area",row.details?.preferredArea], ["Timeline",row.details?.timeline],
    ["Requested visit",row.details?.preferredVisit], ["Requested callback",row.details?.callbackTime],
    ["Scheduled callback",row.callbackAt ? dateLabel(row.callbackAt) : undefined], ["Visit time",row.visitAt ? dateLabel(row.visitAt) : undefined],
  ];
  const hasFields=fields.some(([,value])=>value);
  const callUrl=row.sourceCallId ? `/workspace/calls?${row.source==="practice" ? "call" : "live"}=${encodeURIComponent(row.sourceCallId)}` : null;
  const label=row.source==="practice" ? "Practice" : row.source==="live" ? "Live test" : "Enquiry";
  return <article className={`bd-box ${styles.followUp}`}>
    <div className={styles.followUpHead}>
      <div><h3>{row.contactName}</h3><p>{[row.projectName,row.projectLocation,row.phone].filter(Boolean).join(" · ")}</p></div>
      <div className={styles.badges}><span className="bd-pill">{label}</span><span className={`bd-pill ${styles.stage}`}>{stages[row.status]}</span></div>
    </div>
    {row.notes && <p>{row.notes}</p>}
    {row.details?.optOut && <p className={styles.signal}>This contact asked to stop receiving calls.</p>}
    {row.details?.needsHuman && !row.details.optOut && <p className={styles.signal}>A team member should review this enquiry.</p>}
    {hasFields && <dl className={styles.details}>{fields.map(([label,value])=>value && <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
    <div className={styles.cardActions}>
      <Button secondary onClick={open}>Update follow-up</Button>
      {callUrl ? <InlineLink href={callUrl}>View conversation</InlineLink> : !row.details?.optOut && row.status!=="closed" && <InlineLink href={"/workspace/agents?followup="+encodeURIComponent(row.id)}>Open voice agents</InlineLink>}
    </div>
  </article>;
}

function FollowUpEditor({row,slots,mutate,busy,close}:{row:PropertyFollowUp;slots:PropertyVisitSlot[];mutate:PanelProps["mutate"];busy:boolean;close:()=>void}) {
  const [requestedStatus,setStatus]=useState<Stage>(row.status);
  const canAttend=!!row.visitAt && (row.status==="booked" || row.status==="attended") && (row.source==="practice" || Date.parse(row.visitAt)<=Date.now());
  const options=(Object.keys(stages) as Stage[]).filter(stage=>stage==="attended" ? canAttend : !row.details?.optOut || stage==="closed");
  const status=options.includes(requestedStatus) ? requestedStatus : "closed";

  async function update(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form=new FormData(event.currentTarget);
    const visitSlotId=status==="booked" ? String(form.get("visitSlotId")) : undefined;
    const callbackAt=status==="callback" ? isoFromIndiaTime(String(form.get("callbackAt"))) : undefined;
    if (status==="callback" && !callbackAt) return;
    if (await mutate({type:"followup.update",id:row.id,status,visitSlotId,callbackAt},"Follow-up updated.")) close();
  }

  return <Modal title="Update follow-up" close={()=>{if (!busy) close();}}>
    <form className="bd-form" onSubmit={update}>
      <p className="bd-form-note">{row.contactName} · {row.projectName}{row.source==="practice" && " · Practice"}</p>
      <label>Status<select value={status} onChange={e=>setStatus(e.target.value as Stage)}>{options.map(stage=><option key={stage} value={stage}>{stages[stage]}</option>)}</select></label>
      {status==="callback" && <label>Callback time (IST)<input name="callbackAt" type="datetime-local" defaultValue={indiaTimeInput(row.callbackAt)} required/></label>}
      {status==="callback" && <p className="bd-form-note">CallsWins records the callback time for your team.</p>}
      {status==="booked" && <>
        <label>Visit slot<select name="visitSlotId" defaultValue={row.visitSlotId || ""} required>
          <option value="">{slots.length ? "Choose a time" : "No available slots"}</option>
          {slots.map(slot=><option key={slot.id} value={slot.id}>{dateLabel(slot.startsAt)}</option>)}
        </select></label>
        <p className="bd-form-note">{slots.length ? "This reserves the visit inside CallsWins. Share the details with the buyer separately." : "Add a visit slot for this property before saving a booking."}</p>
      </>}
      <div className="bd-actions"><Button secondary onClick={close} disabled={busy}>Cancel</Button><Button type="submit" busy={busy} disabled={status==="booked" && !slots.length}>Save follow-up</Button></div>
    </form>
  </Modal>;
}
