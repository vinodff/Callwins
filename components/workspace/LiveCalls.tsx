"use client";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { PhoneCall, RefreshCw } from "lucide-react";
import type { Agent, LiveCallView as LiveCall } from "../../lib/types";
import { api, messageOf } from "./http";
import { Button, duration, Modal, timeStamp } from "./ui";

export type LiveAccess = {enabled:boolean; numbers:string[]};
const labels:Record<LiveCall["status"],string> = {
  submitting:"Submitting request", unconfirmed:"Receipt unconfirmed", queued:"Queued", ringing:"Ringing",
  connected:"Connected", completed:"Completed", failed:"Failed", "no-answer":"No answer", busy:"Busy",
};
const polling = (call:LiveCall) => (call.status==="submitting" && call.retryAt>Date.now()) || (call.hasReceipt && ["queued","ringing","connected"].includes(call.status));

export function LiveDial({agent,numbers,close,onQueued}:{agent:Agent;numbers:string[];close:()=>void;onQueued:(id:string)=>void}) {
  const [phone,setPhone]=useState("");
  const [confirmed,setConfirmed]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const request=useRef({fingerprint:"",id:""});
  async function dial(e:FormEvent<HTMLFormElement>) {
    e.preventDefault(); if (busy || !confirmed) return;
    const name=String(new FormData(e.currentTarget).get("name"));
    const fingerprint=JSON.stringify([agent.id,phone,name]);
    if (request.current.fingerprint!==fingerprint) request.current={fingerprint,id:crypto.randomUUID()};
    setBusy(true); setError("");
    try {
      const result=await api<{call:LiveCall}>("/api/live",{action:"queue",id:request.current.id,agentId:agent.id,phone,name,confirmed});
      onQueued(result.call.id);
    } catch(err) { setError(messageOf(err)); setBusy(false); }
  }
  return <Modal title="Place a live test call" close={()=>{if (!busy) close();}}>
    <p className="bd-form-note">{agent.name} will place a real outbound call through your connected carrier. Carrier and AI usage charges may apply.</p>
    <form onSubmit={dial} className="bd-form"><label>Contact name<input name="name" maxLength={100} required autoComplete="off"/></label>
      <label>Approved test number<select required value={phone} onChange={e=>{setPhone(e.target.value);setConfirmed(false);}}><option value="">Choose a number</option>{numbers.map(n=><option key={n}>{n}</option>)}</select></label>
      <label className="bd-live-confirm"><input type="checkbox" required checked={confirmed} disabled={!phone} onChange={e=>setConfirmed(e.target.checked)}/><span>I have permission to place this real call to {phone || "the selected number"} now.</span></label>
      {error && <p className="bd-alert" role="alert">{error}</p>}
      <div className="bd-actions"><Button secondary disabled={busy} onClick={close}>Cancel</Button><Button type="submit" busy={busy} disabled={!phone || !confirmed}><PhoneCall size={15}/>Place real call</Button></div>
    </form></Modal>;
}

export function LiveHistory({enabled}:{enabled:boolean}) {
  const [calls,setCalls]=useState<LiveCall[]>([]);
  const [detail,setDetail]=useState("");
  const [error,setError]=useState("");
  const [retryOpen,setRetryOpen]=useState(false);
  const [busy,setBusy]=useState(false);
  const [autoRefreshing,setAutoRefreshing]=useState(false);
  const handling=useRef(false);
  const [now,setNow]=useState(Date.now);
  const call=calls.find(row=>row.id===detail);
  const merge=useCallback((latest:LiveCall)=>{
    setCalls(old=>[latest,...old.filter(row=>row.id!==latest.id)].sort((a,b)=>b.createdAt.localeCompare(a.createdAt)));
  },[]);
  useEffect(()=>{
    let active=true;
    const target=new URLSearchParams(window.location.search).get("live");
    if (target) setDetail(target);
    void api<{calls:LiveCall[]}>("/api/live").then(r=>{if(active)setCalls(r.calls);}).catch(e=>{if(active)setError(messageOf(e));});
    return ()=>{active=false;};
  },[]);
  const pendingIds=calls.filter(polling).map(row=>row.id).join(",");
  useEffect(()=>{
    if (!enabled || !pendingIds) return;
    let active=true;
    const timer=setInterval(async()=>{
      if (handling.current) return;
      handling.current=true;
      setAutoRefreshing(true);
      try {
        for (const id of pendingIds.split(",")) {
          if (!active) return;
          const result=await api<{call:LiveCall}>("/api/live",{action:"refresh",id});
          if (active) merge(result.call);
        }
        if(active)setError("");
      }catch(e){if(active)setError(messageOf(e));}finally{handling.current=false;setAutoRefreshing(false);}
    },6500);
    return ()=>{active=false;clearInterval(timer);};
  },[pendingIds,enabled,merge]);
  useEffect(()=>{
    if (call?.status!=="submitting") return;
    const wait=Math.max(0,call.retryAt-Date.now())+50;
    const timeout=setTimeout(()=>setNow(Date.now()),wait);
    return ()=>clearTimeout(timeout);
  },[call?.status,call?.retryAt]);
  async function action(command:"refresh"|"retry") {
    if (!call || handling.current) return;
    handling.current=true; setBusy(true);setError("");
    try {
      const result=await api<{call:LiveCall}>("/api/live",{action:command,id:call.id,confirmed:command==="retry"});
      merge(result.call);setRetryOpen(false);setNow(Date.now());
    }catch(e){setError(messageOf(e));}finally{handling.current=false;setBusy(false);}
  }
  function close() {setDetail("");setRetryOpen(false);setError("");}
  if (!calls.length && !error) return null;
  return <section className="bd-box bd-live-history"><div className="bd-box-title"><h2>Live carrier calls</h2></div>
    {error && !call && <div className="bd-alert" role="alert">{error}</div>}
    {calls.map(c=><button key={c.id} className="bd-activity-row bd-live-row" onClick={()=>{setDetail(c.id);setError("");setRetryOpen(false);}}><span className="bd-avatar"><PhoneCall size={16}/></span><span><b>{c.name}</b><small>{c.phone} · {c.agentName} · {timeStamp(c.createdAt)}</small></span><span className="bd-pill">{labels[c.status]}</span></button>)}
    {call && <Modal title="Live call details" close={close}><div className="bd-detail">
      <div className="bd-between"><h3>{call.name}</h3><span className="bd-pill" role="status">{labels[call.status]}</span></div><p>{call.phone} · {timeStamp(call.createdAt)}</p>
      <dl className="bd-facts">{Object.entries({Agent:call.agentName,Language:call.language,Duration:duration(call.duration),Direction:"Outbound"}).map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {call.summary && <><h4>Carrier summary</h4><p>{call.summary}</p></>}
      <h4>Call transcript</h4>{call.transcript.length ? <ol className="bd-transcript">{call.transcript.map((line,i)=><li key={i}><b>{line.speaker}</b><p>{line.text}</p></li>)}</ol> : <p className="bd-form-note">The call transcript is not available yet.</p>}
      {error && <div className="bd-alert" role="alert">{error}</div>}
      {enabled && call.hasReceipt && <Button secondary busy={busy || autoRefreshing} onClick={()=>void action("refresh")}><RefreshCw size={15}/>Refresh carrier status</Button>}
      {enabled && !call.hasReceipt && (call.status==="unconfirmed" || call.retryAt<=now) && <div className="bd-form"><p className="bd-form-note">The carrier receipt is unconfirmed. Retrying sends the same request ID and may place the call if the carrier has not received it.</p>
        {!retryOpen ? <div><Button secondary onClick={()=>setRetryOpen(true)}>Retry existing request</Button></div> : <div className="bd-actions"><Button secondary onClick={()=>setRetryOpen(false)}>Cancel</Button><Button busy={busy || autoRefreshing} onClick={()=>void action("retry")}>Confirm retry to {call.phone}</Button></div>}</div>}
    </div></Modal>}</section>;
}
