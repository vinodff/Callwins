"use client";
import { useCallback, useEffect, useRef, useState, type Dispatch, type FormEvent, type SetStateAction } from "react";
import { PhoneCall, Plus, RefreshCw } from "lucide-react";
import type { Agent, LiveCallView as LiveCall } from "../../lib/types";
import { api, messageOf } from "./http";
import { AddRecipient, useCallerIds } from "./Numbers";
import { Button, duration, InlineLink, Modal, timeStamp } from "./ui";

export type LiveAccess = {enabled:boolean; canManageRecipients:boolean; fixedRecipient?:boolean; numbers:string[]; callActions?:{whatsapp:boolean;visits:boolean;convoWins?:boolean}};
export const liveStatusLabel:Record<LiveCall["status"],string> = {
  submitting:"Submitting request", unconfirmed:"Receipt unconfirmed", queued:"Queued", ringing:"Ringing",
  connected:"Connected", completed:"Completed", failed:"Failed", "no-answer":"No answer", busy:"Busy",
};
const polling = (call:LiveCall) => (call.status==="submitting" && call.retryAt>Date.now()) || (call.hasReceipt && ["queued","ringing","connected"].includes(call.status));

export function LiveDial({agent,live,close,onQueued,onNumbersChange,initialContact}: {
  agent:Agent;
  live:LiveAccess;
  close:()=>void;
  onQueued:(id:string)=>void;
  onNumbersChange:(numbers:string[])=>void;
  initialContact?:{name:string;phone:string;callbackId?:string};
}) {
  const {numbers} = live;
  const canManageRecipients=live.canManageRecipients && !live.fixedRecipient;
  const callers = useCallerIds();
  const [phone,setPhone]=useState(initialContact ? (numbers.includes(initialContact.phone) ? initialContact.phone : "") : numbers.length===1 ? numbers[0] : "");
  const [name,setName]=useState(initialContact?.name || "");
  const [callerId,setCallerId]=useState("");
  const [confirmed,setConfirmed]=useState(false);
  const [whatsapp,setWhatsApp]=useState(false);
  const [website,setWebsite]=useState("");
  const [sender,setSender]=useState("");
  const [checking,setChecking]=useState(!!live.callActions?.convoWins && ["English","Hindi","Telugu"].includes(agent.language));
  const [connectionError,setConnectionError]=useState("");
  const productCall=!!agent.product;
  const pilotPhone=live.fixedRecipient && numbers.length===1 && numbers[0]===phone ? phone : "";
  useEffect(()=>{
    setWebsite("");setSender("");setWhatsApp(false);setConnectionError("");setConfirmed(false);
    const enabled=!!live.callActions?.convoWins && ["English","Hindi","Telugu"].includes(agent.language);
    setChecking(enabled);
    if (!enabled) return;
    let active=true;
    void api<{connected:boolean;website?:string;sender?:string;agentId?:string;recipient?:string}>("/api/live/convowins?agent="+encodeURIComponent(agent.id)).then(result=>{
      if (active && result.connected && result.website) {
        setWebsite(result.website);
        setSender(result.sender ?? "");
        // Only a verified, single-recipient pilot has a standing operator
        // preference. The customer must still confirm during this call.
        if (productCall && pilotPhone && result.agentId===agent.id && result.sender &&
            result.recipient===pilotPhone.slice(-4)) setWhatsApp(true);
      } else if (active && productCall) {
        setConnectionError("WhatsApp is unavailable for this agent. Check the sender in Integrations.");
      }
    }).catch(()=>{if(active)setConnectionError("Could not check ConvoWins. Review Integrations before requesting a link.");}).finally(()=>{if(active)setChecking(false);});
    return ()=>{active=false;};
  },[live.callActions?.convoWins,agent.language,agent.id,productCall,pilotPhone]);
  const [visits,setVisits]=useState(false);
  const [busy,setBusy]=useState(false);
  const [adding,setAdding]=useState(!initialContact && !numbers.length && canManageRecipients);
  const [addingBusy,setAddingBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const [error,setError]=useState("");
  const recipientInput=useRef<HTMLInputElement>(null);
  const phoneSelect=useRef<HTMLSelectElement>(null);
  const contactNameInput=useRef<HTMLInputElement>(null);
  const submitting=useRef(false);
  const request=useRef({fingerprint:"",id:""});
  const callerRequired=!!callers.data && !callers.data.defaultCallerId;
  const callerReady=!callers.loading && !callers.error && (callerId ? callers.data?.callerIds.includes(callerId) : !!callers.data?.defaultCallerId);
  useEffect(()=>{
    if (adding) recipientInput.current?.focus();
    else phoneSelect.current?.focus();
  },[adding]);
  async function dial(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (checking || submitting.current || !confirmed || !phone || !name.trim() || !callerReady) return;
    const contactName=name.trim();
    const fingerprint=JSON.stringify([agent.id,phone,contactName,callerId,whatsapp,website,visits]);
    if (request.current.fingerprint!==fingerprint) request.current={fingerprint,id:initialContact?.callbackId ?? crypto.randomUUID()};
    submitting.current=true;
    setBusy(true);
    setError("");
    try {
      const result=await api<{call:LiveCall}>("/api/live",{action:"queue",id:request.current.id,agentId:agent.id,phone,name:contactName,confirmed,whatsapp,...(callerId ? {callerId} : {}),...(whatsapp ? {convoWins:!!website,website} : {}),...(visits ? {visits} : {})});
      if (result.call.status==="failed" && !result.call.hasReceipt && !initialContact?.callbackId) {
        request.current={fingerprint:"",id:""};
        setConfirmed(false);
        setError(result.call.summary || "The carrier could not accept the call. Check your caller ID and try again.");
        return;
      }
      onQueued(result.call.id);
    } catch(err) {
      setError(messageOf(err));
    } finally {
      submitting.current=false;
      setBusy(false);
    }
  }
  const otherCallers=callers.data?.callerIds.filter(number=>number!==callers.data?.defaultCallerId) || [];
  return <Modal title="Place a live test call" close={()=>{if (!busy && !addingBusy) close();}}>
    {adding ? <>
      <p className="bd-form-note">Save a recipient to use for this call and future live tests.</p>
      <AddRecipient inputRef={recipientInput} onBusyChange={setAddingBusy} close={()=>{if (numbers.length) setAdding(false); else close();}} onAdded={({numbers,phone})=>{
        onNumbersChange(numbers);setPhone(phone);setConfirmed(false);setAdding(false);setNotice("Added " + phone + " as an approved test recipient.");
      }}/>
    </> : <>
      <p className="bd-form-note">{agent.name} will place a real outbound call through your connected carrier. Carrier and AI usage charges may apply.</p>
      <form onSubmit={dial} className="bd-form">
        <label>Contact name<input ref={contactNameInput} name="name" maxLength={100} required autoComplete="off" value={name} readOnly={!!initialContact?.callbackId} disabled={busy} onChange={event=>setName(event.target.value)}/></label>
        <label>Approved test number<select ref={phoneSelect} required value={phone} disabled={busy || !!initialContact} onChange={event=>{setPhone(event.target.value);setConfirmed(false);}}>
          <option value="">Choose a number</option>
          {numbers.map(number=><option key={number}>{number}</option>)}
        </select></label>
        {initialContact && !numbers.includes(initialContact.phone) && <p className="bd-form-note">Approve this number for testing in <InlineLink href="/workspace/connections#phone-numbers">Integrations</InlineLink> if you have permission.</p>}
        {canManageRecipients && !initialContact && <div><button className="bd-textlink" type="button" disabled={busy} onClick={()=>{setError("");setNotice("");setAdding(true);}}><Plus size={14} aria-hidden="true"/>Add another test number</button></div>}
        {!!otherCallers.length && <label>Caller ID<select required={callerRequired} value={callerId} disabled={busy} onChange={event=>{setCallerId(event.target.value);setConfirmed(false);}}>
          <option value="">{callers.data?.defaultCallerId ? callers.data.defaultCallerId + " (default)" : "Choose a caller ID"}</option>
          {otherCallers.map(number=><option key={number}>{number}</option>)}
        </select></label>}
        {!otherCallers.length && callers.data?.defaultCallerId && <p className="bd-form-note">Calling from {callers.data.defaultCallerId}.</p>}
        {callers.loading && <p className="bd-form-note" role="status">Checking available caller IDs…</p>}
        {callerRequired && !otherCallers.length && <p className="bd-form-note" role="status">No active Vobiz caller ID is available. Check your numbers in Integrations.</p>}
        {callers.error && <div className="bd-alert" role="status">Couldn’t check your caller ID. Try again before placing a call. <button className="bd-textlink" type="button" onClick={()=>{setCallerId("");setConfirmed(false);callers.refresh();contactNameInput.current?.focus();}}>Retry caller ID check</button></div>}
        {["English","Hindi","Telugu"].includes(agent.language) && <>
          {checking && <p role="status">Checking WhatsApp connection…</p>}
          {connectionError && <p role="status">{connectionError}</p>}
          {sender && <p className="bd-form-note">WhatsApp sender ending {sender}. A message requires the caller’s consent.</p>}
          {(website || (!agent.product && live.callActions?.whatsapp)) && <label className="bd-live-confirm"><input type="checkbox" checked={whatsapp} disabled={busy || checking} onChange={event=>{setWhatsApp(event.target.checked);setConfirmed(false);}}/>{website ? "Send "+(agent.product ? "approved details and " : "")+website+" via ConvoWins after verbal confirmation" : "Send the approved website link if the customer agrees on the call"}</label>}
          {live.callActions?.visits && agent.property && <label className="bd-live-confirm"><input type="checkbox" checked={visits} disabled={busy} onChange={event=>{setVisits(event.target.checked);setConfirmed(false);}}/>Let the customer confirm a site visit or choose a new time</label>}
        </>}
        <label className="bd-live-confirm"><input type="checkbox" required checked={confirmed} disabled={busy || checking || !phone} onChange={event=>setConfirmed(event.target.checked)}/><span>I have permission to place this real call to {phone || "the selected number"} now.</span></label>
        {error && <p className="bd-alert" role="alert">{error}</p>}
        <div className="bd-actions">
          <Button secondary disabled={busy} onClick={close}>Cancel</Button>
          <Button type="submit" busy={busy} disabled={checking || !phone || !confirmed || !name.trim() || !callerReady}><PhoneCall size={15} aria-hidden="true"/>Place real call</Button>
        </div>
      </form>
    </>}
    <p className="bd-number-feedback" role="status">{notice}</p>
  </Modal>;
}

export function LiveHistory({enabled,calls,visibleCalls,setCalls,detail,selectDetail}:{enabled:boolean;calls:LiveCall[];visibleCalls:LiveCall[];setCalls:Dispatch<SetStateAction<LiveCall[]>>;detail:string;selectDetail:(id:string)=>void}) {
  const [error,setError]=useState<{callId:string;message:string} | null>(null);
  const [refreshError,setRefreshError]=useState("");
  const [retryOpen,setRetryOpen]=useState(false);
  const [busy,setBusy]=useState(false);
  const [autoRefreshing,setAutoRefreshing]=useState(false);
  const handling=useRef(false);
  const [now,setNow]=useState(Date.now);
  const call=calls.find(row=>row.id===detail);
  const merge=useCallback((latest:LiveCall)=>{
    setCalls(old=>[latest,...old.filter(row=>row.id!==latest.id)].sort((a,b)=>b.createdAt.localeCompare(a.createdAt)));
  },[setCalls]);
  useEffect(()=>{setRetryOpen(false);},[detail]);
  const pendingIds=calls.filter(polling).map(row=>row.id).join(",");
  useEffect(()=>{
    if (!enabled || !pendingIds) return;
    let active=true;
    const timer=setInterval(async()=>{
      if (handling.current) return;
      handling.current=true;
      setAutoRefreshing(true);
      try {
        let failed=false;
        for (const id of pendingIds.split(",")) {
          if (!active) return;
          try {
            const result=await api<{call:LiveCall}>("/api/live",{action:"refresh",id});
            if (active) merge(result.call);
          } catch {failed=true;}
        }
        if (active) setRefreshError(failed ? "Some live call updates are unavailable. Open a call to refresh it." : "");
      } finally {handling.current=false;setAutoRefreshing(false);}
    },6500);
    return ()=>{active=false;clearInterval(timer);};
  },[pendingIds,enabled,merge]);
  useEffect(()=>{
    if (call?.status!=="submitting") return;
    const wait=Math.max(0,call.retryAt-Date.now())+50;
    const timeout=setTimeout(()=>setNow(Date.now()),wait);
    return ()=>clearTimeout(timeout);
  },[call?.status,call?.retryAt]);
  async function action(command:"refresh"|"retry"|"review") {
    if (!call || handling.current) return;
    handling.current=true; setBusy(true);setError(null);
    try {
      const result=await api<{call:LiveCall}>("/api/live",{action:command,id:call.id,confirmed:command==="retry"});
      merge(result.call);setRetryOpen(false);setNow(Date.now());
      if (command==="refresh") setRefreshError("");
    }catch(e){setError({callId:call.id,message:messageOf(e)});}finally{handling.current=false;setBusy(false);}
  }
  function close() {selectDetail("");setRetryOpen(false);setError(null);}
  if (!visibleCalls.length && !call && !refreshError) return null;
  return <section className="bd-box bd-live-history"><div className="bd-box-title"><h2>Live carrier calls</h2></div>
    {refreshError && !call && <div className="bd-alert" role="status">{refreshError}</div>}
    {visibleCalls.map(c=><button key={c.id} className="bd-activity-row bd-live-row" onClick={()=>{selectDetail(c.id);setError(null);setRetryOpen(false);}}><span className="bd-avatar"><PhoneCall size={16}/></span><span><b>{c.name}</b><small>{c.phone} · {c.agentName} · {timeStamp(c.createdAt)}</small></span><span className="bd-pill">{liveStatusLabel[c.status]}</span></button>)}
    {call && <Modal title="Live call details" close={close}><div className="bd-detail">
      <div className="bd-between"><h3>{call.name}</h3><span className="bd-pill" role="status">{liveStatusLabel[call.status]}</span></div><p>{call.phone} · {timeStamp(call.createdAt)}</p>
      <dl className="bd-facts">{Object.entries({Agent:call.agentName,Language:call.language,Duration:duration(call.duration),Direction:"Outbound",...(call.callerId ? {"Caller ID":call.callerId} : {})}).map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {call.carrierCharge && <p className="bd-form-note"><b>Vobiz charge</b> {new Intl.NumberFormat("en-IN",{style:"currency",currency:call.carrierCharge.currency}).format(call.carrierCharge.amountMinor/100)} for {call.carrierCharge.billableSeconds} billed seconds.</p>}
      {call.summary && <><h4>Carrier summary</h4><p>{call.summary}</p></>}
      {call.review ? <><h4>AI call notes</h4><p>{call.review.summary}</p>{call.review.nextStep && <p><b>Next step</b> {call.review.nextStep}</p>}{call.review.property && <InlineLink href="/workspace/follow-ups?mode=real">Open property follow-ups</InlineLink>}</> : enabled && call.hasReceipt && call.status==="completed" && call.transcript.some(line=>line.speaker==="Contact") && <div>
        <Button secondary busy={busy || autoRefreshing} onClick={()=>void action("review")}>Generate AI call notes</Button>
        <p className="bd-form-note">Sarvam reads the transcript to suggest a summary and next step.</p>
      </div>}
      <h4>Call transcript</h4>{call.transcript.length ? <ol className="bd-transcript">{call.transcript.map((line,i)=><li key={i}><b>{line.speaker}</b><p>{line.text}</p></li>)}</ol> : <p className="bd-form-note">The call transcript is not available yet.</p>}
      {error?.callId===call.id && <div className="bd-alert" role="alert">{error.message}</div>}
      {enabled && call.hasReceipt && <Button secondary busy={busy || autoRefreshing} onClick={()=>void action("refresh")}><RefreshCw size={15}/>Refresh carrier status</Button>}
      {call.campaignName && <p className="bd-form-note">Campaign · {call.campaignName}</p>}
      {enabled && !call.campaignId && !call.hasReceipt && (call.status==="unconfirmed" || (call.status==="submitting" && call.retryAt<=now)) && <div className="bd-form"><p className="bd-form-note">The carrier receipt is unconfirmed. Retrying sends the same request ID and may place the call if the carrier has not received it.</p>
        {!retryOpen ? <div><Button secondary onClick={()=>setRetryOpen(true)}>Retry existing request</Button></div> : <div className="bd-actions"><Button secondary onClick={()=>setRetryOpen(false)}>Cancel</Button><Button busy={busy || autoRefreshing} onClick={()=>void action("retry")}>Confirm retry to {call.phone}</Button></div>}</div>}
    </div></Modal>}</section>;
}
