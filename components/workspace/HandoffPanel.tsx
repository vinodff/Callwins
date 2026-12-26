"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { Headset } from "lucide-react";
import type { HandoffSettings, HandoffView } from "../../lib-live/handoff-workspace";
import { Button, Modal } from "./ui";
import styles from "./PropertyWorkspace.module.css";

const weekdays=["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
const format=new Intl.DateTimeFormat("en-IN",{day:"numeric",month:"short",hour:"numeric",minute:"2-digit",timeZone:"Asia/Kolkata"});

export function HandoffPanel({agentId}:{agentId:string}) {
  const [open,setOpen]=useState(false);
  const [view,setView]=useState<HandoffView>();
  const [draft,setDraft]=useState<HandoffSettings>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  async function load(command?:{action:"complete";id:string}|({action:"configure"} & HandoffSettings)) {
    setBusy(true);
    setNotice("");
    setError("");
    try {
      const res=await fetch("/api/live/handoff?agentId="+encodeURIComponent(agentId),{
        method:command ? "POST" : "GET",cache:"no-store",headers:{"Content-Type":"application/json"},
        body:command && JSON.stringify(command)
      });
      const data=await res.json();
      if (!res.ok) throw Error(data.error || "Could not read team settings.");
      setView(data);
      if (!draft || command?.action==="configure") setDraft(data.settings);
      if (command) setNotice(command.action==="configure" ? "Team settings saved." : "Callback closed.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reach team settings. Try again.");
    } finally {setBusy(false);}
  }
  const pending=view?.requests.filter(row=>!row.closedAt) ?? [];
  return <>
    <button type="button" className="bd-textlink" onClick={()=>{setOpen(true);void load();}}>
      <Headset size={15} aria-hidden/>Team transfers &amp; callbacks
    </button>
    {open && createPortal(<Modal title="Team transfers & callbacks" close={()=>{
      if (!busy) {setOpen(false);setDraft(undefined);setView(undefined);}
    }}>
      <div className="bd-form" aria-busy={busy}>
        {error && <div role="alert" className="bd-alert">{error}</div>}
        {notice && <span role="status">{notice}</span>}
        {!view && busy && <span role="status">Loading team settings…</span>}
        {view && draft && <>
          <fieldset className={styles.projectFields} disabled={busy}>
            <legend>Live transfers</legend>
            <label>Verified team line
              <select value={draft.number} onChange={e=>setDraft(e.target.value ? {...draft,number:e.target.value} : {...view.settings,number:"",callbacks:draft.callbacks})}>
                <option value="">Off</option>
                {view.lines.map(line=><option key={line}>{line}</option>)}
              </select>
            </label>
            {!view.lines.length && <p className="bd-form-note">Ask your administrator to verify a staff number for this agent. You can still collect callback requests.</p>}
            {!!view.lines.length && !view.enabled && <p className="bd-form-note">Live transfers are disabled on this deployment.</p>}
            {draft.number && <>
              <p className="bd-form-note">The caller must agree first. A team member hears the topic and presses 1 to accept. This uses an additional paid phone line.</p>
              <label>Team time zone
                <select value={draft.timeZone ?? "Asia/Kolkata"} onChange={e=>setDraft({...draft,timeZone:e.target.value})}>
                  {[...new Set(["Asia/Kolkata","UTC",...(Intl.supportedValuesOf?.("timeZone") ?? []),draft.timeZone].filter(Boolean))].map(zone=><option key={zone}>{zone}</option>)}
                </select>
              </label>
              <div className="bd-grid2">
                <label>Opens<input type="time" value={draft.start} onChange={e=>setDraft({...draft,start:e.target.value})}/></label>
                <label>Closes<input type="time" value={draft.end} onChange={e=>setDraft({...draft,end:e.target.value})}/></label>
              </div>
              <div className={styles.agentActions} role="group" aria-label="Working days">{weekdays.map((day,index)=>
                <label key={day} className="bd-live-confirm"><input type="checkbox" checked={draft.days.includes(index)}
                  onChange={e=>setDraft({...draft,days:e.target.checked ? [...draft.days,index] : draft.days.filter(d=>d!==index)})}/>{day}</label>)}</div>
            </>}
            <label className="bd-live-confirm"><input type="checkbox" checked={draft.callbacks}
              onChange={e=>setDraft({...draft,callbacks:e.target.checked})}/>Collect callback requests with permission</label>
            <Button disabled={busy} onClick={()=>void load({...draft,action:"configure"})}>Save team settings</Button>
          </fieldset>
          <div className={styles.agentActions}>
            <strong>Open requests ({pending.length})</strong>
            <Button secondary disabled={busy} onClick={()=>void load()}>Refresh requests</Button>
          </div>
          <p className="bd-form-note">Times are caller preferences. Your team handles each call manually. Closing a request never dials a number.</p>
          {pending.map(row=><section key={row.id} className={styles.projectFields}>
            <strong>{row.blocked ? "Do not call — opted out" : row.phone}</strong>
            <span>{row.language} · {row.topic}</span>
            <span>Requested time · <bdi>{row.when}</bdi></span>
            <span className="bd-form-note">Received {format.format(new Date(row.requestedAt))} IST</span>
            <Button disabled={busy} secondary onClick={()=>void load({action:"complete",id:row.id})}>
              {row.blocked ? "Close request" : "Mark complete"}
            </Button>
          </section>)}
        </>}
      </div>
    </Modal>,document.body)}
  </>;
}
