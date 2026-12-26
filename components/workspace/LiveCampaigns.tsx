"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Clock3, Download, Pause, Play, Plus, Radio, RefreshCw } from "lucide-react";
import { campaignStats, nextCallingTime, type CampaignRecipient, type LiveCampaign } from "../../lib/live-campaign";
import { CampaignEditor } from "./CampaignEditor";
import { liveStatusLabel, type LiveAccess } from "./LiveCalls";
import { api, messageOf } from "./http";
import { Button, downloadCsv, duration, Empty, InlineLink, Modal, type PanelProps } from "./ui";
import styles from "./LiveCampaigns.module.css";

const endpoint="/api/live/campaigns";
const weekdays=["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
const indianTime=new Intl.DateTimeFormat("en-IN",{timeZone:"Asia/Kolkata",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"});
const when=(time:number)=>indianTime.format(time)+" IST";
const hour=(n:number)=>String(n).padStart(2,"0")+":00";
const money=(minor:number,currency:string)=>new Intl.NumberFormat("en-IN",{style:"currency",currency}).format(minor/100);
function statusOf(person:CampaignRecipient,stopped:boolean) {
  const last=person.attempts.at(-1);
  if (person.excluded) return person.excluded;
  if (person.due) return stopped ? "Retry cancelled" : "Retry scheduled";
  return last ? liveStatusLabel[last.status] : stopped ? "Cancelled" : "Pending";
}

function exportCampaign(campaign:LiveCampaign) {
  const {recipients}=campaign.data;
  const rows:(string|number)[][]=[["Name","Phone","Result","Attempt","Call ID","Status","Started (UTC)","Seconds","Currency","Charge","Retry (UTC)"]];
  for (const person of recipients) {
    const result=statusOf(person,campaign.status==="cancelled");
    if (!person.attempts.length) rows.push([person.name,person.phone,result,0,"","","","","","",""]);
    person.attempts.forEach((attempt,index)=>rows.push([person.name,person.phone,result,index+1,attempt.id,attempt.status,
      new Date(attempt.started).toISOString(),attempt.duration,attempt.charge?.currency ?? "",attempt.charge ? attempt.charge.amountMinor/100 : "",
      person.due && campaign.status!=="cancelled" ? new Date(person.due).toISOString() : ""]));
  }
  downloadCsv("campaign-"+campaign.id+".csv",rows);
}

function CampaignResults({row}:{row:LiveCampaign}) {
  const [query,setQuery]=useState("");
  const [filter,setFilter]=useState("");
  const people=row.data.recipients;
  const stopped=row.status==="cancelled";
  const statuses=new Set(people.map(p=>statusOf(p,stopped)));
  const visible=people.filter(p=>(!filter || filter===statusOf(p,stopped)) && (p.name+" "+p.phone).toLowerCase().includes(query.trim().toLowerCase()));
  return <div className={styles.results}>
    <div className="bd-tools">
      <input type="search" aria-label="Search campaign recipients" placeholder="Search by name or number" value={query} onChange={e=>setQuery(e.target.value)}/>
      <select aria-label="Filter recipient status" value={filter} onChange={e=>setFilter(e.target.value)}>
        <option value="">All results</option>{[...statuses].map(s=><option key={s}>{s}</option>)}
      </select>
      <Button secondary onClick={()=>exportCampaign(row)}><Download size={15}/>Export list</Button>
      {!!campaignStats(row).attempts && <InlineLink href={"/workspace/calls?liveCampaign="+row.id}>Conversations</InlineLink>}
    </div>
    <div className="bd-table-scroll"><table className="bd-table">
      <thead><tr><th>Recipient</th><th>Result</th><th>Attempts</th><th>Talk time</th><th>Carrier charge</th></tr></thead>
      <tbody>{visible.map(person=><tr key={person.phone}>
        <td><b>{person.name}</b><small>{person.phone}</small></td>
        <td>{statusOf(person,stopped)}{!!person.due && !stopped && <small>{when(person.due)}</small>}</td>
        <td data-label="Attempts">{person.attempts.map((a,i)=><div key={a.id}><InlineLink href={"/workspace/calls?live="+a.id}>Call {i+1}</InlineLink></div>)}{!person.attempts.length && "—"}</td>
        <td data-label="Talk time">{duration(person.attempts.reduce((sum,a)=>sum+a.duration,0))}</td>
        <td data-label="Carrier charge">{person.attempts.map(a=><div key={a.id}>{a.charge ? money(a.charge.amountMinor,a.charge.currency) : "—"}</div>)}{!person.attempts.length && "—"}</td>
      </tr>)}</tbody>
    </table></div>
    {!visible.length && <p className="bd-padded">No matching recipients.</p>}
  </div>;
}

type Intent={row:LiveCampaign;action:"start"|"cancel"};
function Confirm({intent,busy,error,close,submit}:{intent:Intent;busy:boolean;error:string;close:()=>void;submit:()=>void}) {
  const [consent,setConsent]=useState(false);
  const {row,action}=intent;
  const {data}=row;
  const cancel=action==="cancel";
  const remaining=data.recipients.filter(p=>!p.excluded && (!p.attempts.length || p.due));
  const label=cancel ? "Cancel campaign" : row.status==="paused" ? "Resume live campaign" : "Start live campaign";
  return <Modal title={label} close={close}><div className="bd-form">
    <strong>{data.name}</strong>
    {cancel ? <p>Cancel all remaining calls and retries? Any call already placed can finish. You can’t restart a cancelled campaign.</p> : <>
      <p>{data.agentName} will call from {data.callerId}. Carrier and voice charges apply.</p>
      {data.followupWebsite && <p>WhatsApp follow-up is enabled for {data.followupWebsite} after each recipient’s verbal confirmation.</p>}
      <p>{remaining.length} waiting · Up to {data.maxAttempts-campaignStats(row).attempts} further attempts · 1 channel</p>
      <p className="bd-form-note">Earliest start {when(nextCallingTime(data,Date.now()))}. {data.stopAt && "Stop by "+when(data.stopAt)+". "}{data.retryDelays?.length ? "Retry unanswered calls after "+data.retryDelays.join(", ")+" minutes." : "No automatic retries."}</p>
      <div className={styles.names}>{remaining.map(p=><div key={p.phone}>{p.name} · {p.phone}</div>)}</div>
      <label className="bd-live-confirm"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>I have permission to call and transcribe these contacts and approve the scheduled calls and any selected retries.</label>
    </>}
    {error && <p role="alert" className="bd-alert">{error}</p>}
    <div className="bd-actions"><Button secondary disabled={busy} onClick={close}>Go back</Button>
      <Button disabled={!cancel && !consent} busy={busy} onClick={submit}>{label}</Button></div>
  </div></Modal>;
}

export function LiveCampaigns(props:PanelProps & {live:LiveAccess}) {
  const params=useSearchParams();
  const [items,setItems]=useState<LiveCampaign[]>();
  const [busy,setBusy]=useState(false);
  const [create,setCreate]=useState(false);
  const [intent,setIntent]=useState<Intent>();
  const [error,setError]=useState("");
  const [open,setOpen]=useState(params.get("id") || "");
  const version=useRef(0);
  const working=useRef(false);
  const refresh=useCallback(async()=>{
    if (working.current) return;
    const request=++version.current;
    try {
      const result=await api<{campaigns:LiveCampaign[]}>(endpoint);
      if (request===version.current) {setItems(result.campaigns);setError("");}
    } catch (error) {if(request===version.current) setError(messageOf(error));}
  },[]);
  useEffect(()=>{void refresh();return ()=>{version.current++;};},[refresh]);
  const running=items?.some(row=>!!row.next_run);
  const missingCharge=items?.some(row=>row.data.recipients.some(p=>p.attempts.some(a=>a.status==="completed" && !a.charge)));
  useEffect(()=>{
    if (intent) return;
    if (!running) {
      if (!missingCharge) return;
      // Allow time for the carrier's final billing callback, then refresh once.
      const timer=setTimeout(()=>void refresh(),15_000);
      return ()=>clearTimeout(timer);
    }
    const timer=setInterval(()=>{if (!document.hidden) void refresh();},6500);
    return ()=>clearInterval(timer);
  },[running,missingCharge,intent,refresh]);
  async function change(input:Record<string,unknown>) {
    if (working.current) return;
    working.current=true;
    version.current++;
    setBusy(true);setError("");
    try {
      const {campaign}=await api<{campaign:LiveCampaign}>(endpoint,input);
      setItems(old=>[campaign,...(old || []).filter(item=>item.id!==campaign.id)]);
      setOpen(campaign.id);setCreate(false);setIntent(undefined);
    } catch (error) {
      if (input.action==="create") throw error;
      setError(messageOf(error));
    } finally {working.current=false;setBusy(false);}
  }
  const close=()=>{if (!working.current) {setIntent(undefined);setCreate(false);void refresh();}};
  return <div className={styles.layout}>
    <div className={styles.bar}><div><b>Live calling</b><p className="bd-form-note">1 channel · {props.live.numbers.length} approved {props.live.numbers.length===1 ? "number" : "numbers"} · Runs with the dashboard closed</p></div>
      <div className={styles.controls}><button className="bd-icon" aria-label="Refresh campaigns" disabled={busy} onClick={()=>void refresh()}><RefreshCw size={16}/></button>
      <Button disabled={busy || !props.data.agents.length || !props.live.enabled || !items} onClick={()=>setCreate(true)}><Plus size={16}/>New live campaign</Button></div>
    </div>
    {error && !intent && <p role="alert" className="bd-alert">{error}</p>}
    {!items && !error && <p role="status">Loading campaigns…</p>}
    {items?.length===0 && <div className="bd-box"><Empty title="Your first live campaign" detail="Choose an agent, import a CSV or use saved contacts, then review your schedule. Saving a draft won’t place a call."
      action={<InlineLink href={!props.data.agents.length ? "/workspace/agents?new=1" : "/workspace/connections#phone-numbers"}>{!props.data.agents.length ? "Create an agent" : "Review approved numbers"}</InlineLink>}/></div>}
    {items?.map(row=>{
      const {data,status}=row;
      const stats=campaignStats(row);
      const stopped=status==="completed" || status==="cancelled";
      const expanded=open===row.id;
      return <article key={row.id} className={"bd-box "+styles.card}>
        <div className={styles.body}>
          <div className={styles.bar}><div className={styles.title}><span className="bd-campaign-icon"><Radio size={19}/></span><div>
            <h2>{data.name}</h2><p className="bd-form-note">{data.agentName} · {data.callerId}</p></div></div>
            <span className={"bd-pill "+status}>{status}</span></div>
          <div className={styles.schedule}><Clock3 size={15}/>{hour(data.startHour)}–{hour(data.endHour)} IST · {data.days?.length===7 || !data.days ? "Every day" : data.days.map(d=>weekdays[d]).join(", ")} · {data.retryDelays?.length ? "Retry after "+data.retryDelays.join(", ")+" min" : "No retries"}</div>
          <div className={styles.stats}>{Object.entries({"Processed":stats.processed+" / "+data.recipients.length,"Waiting":stats.waiting,"Attempts":stats.attempts+" / "+data.maxAttempts,"Connected":stats.connected,"Skipped":stats.skipped,"Talk time":duration(stats.seconds)}).map(([label,value])=>
            <div key={label}><small>{label}</small><strong>{value}</strong></div>)}</div>
          <progress aria-label="Contacts processed" value={stats.processed} max={data.recipients.length}/>
          {!!data.duplicates && <p className="bd-form-note">{data.duplicates} duplicate {data.duplicates===1 ? "row" : "rows"} removed.</p>}
          {data.active!==undefined ? <p role="status">In progress · {data.recipients[data.active].name}</p> : status==="running" && row.next_run && <p role="status">Next check {when(Date.parse(row.next_run))}</p>}
          {data.notice && <p className="bd-alert">{data.notice}</p>}
          <div className={styles.controls}>
            {!stopped && (status==="running" ? <Button secondary busy={busy} onClick={()=>void change({action:"pause",id:row.id,revision:row.revision})}><Pause size={14}/>Pause</Button>
              : <Button disabled={busy || data.active!==undefined} onClick={()=>{setError("");setIntent({row,action:"start"});}}><Play size={14}/>{status==="paused" ? "Review & resume" : "Review & start"}</Button>)}
            <button className="bd-btn bd-secondary" aria-expanded={expanded} onClick={()=>setOpen(expanded ? "" : row.id)}>{expanded ? "Hide recipients" : "Recipients & results"}</button>
            {!stopped && <button className="bd-textlink" disabled={busy} onClick={()=>{setError("");setIntent({row,action:"cancel"});}}>Cancel campaign</button>}
          </div>
        </div>
        {expanded && <CampaignResults row={row}/>}
      </article>;
    })}
    {create && <Modal title="New live campaign" close={close}><CampaignEditor {...props} canFollowUp={props.live.callActions?.convoWins} busy={busy} existing={null} close={close} saveLive={input=>change({...input,action:"create"})}/></Modal>}
    {intent && <Confirm intent={intent} error={error} busy={busy} close={close} submit={()=>void change({action:intent.action,id:intent.row.id,revision:intent.row.revision,confirmed:true,maxAttempts:intent.row.data.maxAttempts})}/>}
  </div>;
}
