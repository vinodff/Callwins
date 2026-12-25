"use client";
import { useState } from "react";
import { Clock3, Pause, Pencil, Play, Plus, Radio, RotateCw } from "lucide-react";
import type { Campaign } from "../../lib/types";
import { Button, Empty, Heading, InlineLink, Modal, timeStamp, type PanelProps } from "./ui";
import { CampaignEditor } from "./CampaignEditor";
import { LiveCampaigns } from "./LiveCampaigns";
import type { LiveAccess } from "./LiveCalls";

type Editor = "new" | Campaign | null;
const hour = (val: number) => String(val).padStart(2, "0") + ":00";
export function Campaigns({ data, mutate, busy, campaignWorker,live }: PanelProps & {campaignWorker:boolean;live:LiveAccess}) {
  const [editor,setEditor] = useState<Editor>(null);
  const [practice,setPractice]=useState(false);
  const showLive=live.canManageRecipients && !practice && !editor;
  return <><Heading title="Campaigns" detail={showLive ? "Schedule calls to approved contacts and track each conversation." : "Rehearse a contact list and calling schedule without dialing."}>
    {!showLive && <Button onClick={() => setEditor("new")} disabled={!data.agents.length}><Plus size={16}/>New campaign</Button>}
  </Heading>
    {live.canManageRecipients && <div role="group" aria-label="Campaign mode" className="bd-box bd-tools">
      <button className={`bd-btn ${showLive ? "bd-primary" : "bd-secondary"}`} aria-pressed={showLive} onClick={()=>setPractice(false)}>Live campaigns</button>
      <button className={`bd-btn ${showLive ? "bd-secondary" : "bd-primary"}`} aria-pressed={!showLive} onClick={()=>setPractice(true)}>Practice campaigns</button>
    </div>}
    {showLive ? <LiveCampaigns data={data} mutate={mutate} busy={busy} live={live}/> : <div className={live.canManageRecipients ? "bd-pad-top" : ""}>
    {data.campaigns.length ? <div className="bd-campaigns">{data.campaigns.map(c => {
      const calls = data.calls.filter(call => call.campaignId === c.id);
      const latest = new Map<string,string>();
      for (const call of calls) if (!latest.has(call.contactId)) latest.set(call.contactId,call.outcome);
      const canRetry = c.contactIds.some(id => latest.get(id) === "no-answer" && !data.contacts.find(contact => contact.id === id)?.dnd);
      return <article className="bd-box bd-campaign" key={c.id}><div className="bd-between"><span className="bd-campaign-icon"><Radio size={20}/></span><span className={"bd-pill " + c.status}>{c.status}</span></div>
        <h2>{c.name}</h2><p className="bd-muted">{c.agentName} · {c.channels} {c.channels === 1 ? "channel" : "channels"}</p><div className="bd-campaign-progress"><div><span>Processed</span><b>{c.completed} / {c.contactIds.length}</b></div><progress value={c.completed} max={c.contactIds.length}/></div>
        <div className="bd-meta"><Clock3 size={14}/>{hour(c.startHour)}–{hour(c.endHour)} IST</div>
        {!!c.retrySchedule?.length && <p className="bd-form-note">{c.retrySchedule.length} waiting to retry · Next at {timeStamp([...c.retrySchedule].sort((a,b)=>a.dueAt.localeCompare(b.dueAt))[0].dueAt)}</p>}
        {c.status === "paused" && c.pauseReason && <p className="bd-alert">{c.pauseReason}</p>}
        <div className="bd-card-actions">{c.status === "completed" ? <Button secondary disabled={!canRetry || busy} onClick={() => void mutate({type:"campaign.retry",id:c.id},"Retry started.")}><RotateCw size={14}/>Retry unanswered</Button> :
        <Button secondary disabled={busy} onClick={() => void mutate({type:c.status === "running" ? "campaign.pause" : "campaign.start",id:c.id}, c.status === "running" ? "Campaign paused." : "Campaign started.")}>{c.status === "running" ? <Pause size={14}/> : <Play size={14}/>} {c.status === "running" ? "Pause" : c.status === "paused" ? "Resume" : "Start"}</Button>}
        <button className="bd-icon" aria-label={"Edit " + c.name} onClick={() => setEditor(c)}><Pencil size={15}/></button>{calls.length > 0 && <InlineLink href={"/workspace/calls?campaign="+c.id}>Results</InlineLink>}</div></article>;
    })}</div> : <Empty title="Your first campaign" detail={data.agents.length ? "Upload a contact list and set your calling hours to run a simulation." : "Create a voice agent, then assign it to a list of contacts."} action={!data.agents.length && <InlineLink href="/workspace/agents?new=1">Create voice agent</InlineLink>}/>}
    {data.campaigns.some(c => c.status === "running") && <p className="bd-form-note bd-pad-top">{campaignWorker ? "The campaign worker processes calls during the scheduled hours." : "Keep this workspace open to process simulated calls during the scheduled hours."}</p>}
    {editor && <Modal title={editor === "new" ? "New campaign" : "Edit campaign"} close={() => setEditor(null)}><CampaignEditor data={data} mutate={mutate} busy={busy} existing={editor === "new" ? null : editor} close={() => setEditor(null)}/></Modal>}</div>}</>;
}
