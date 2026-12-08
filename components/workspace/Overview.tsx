import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowDownLeft, ArrowRight, ArrowUpRight, AudioLines, BookUser, Check, MessagesSquare, Radio } from "lucide-react";
import type { LiveUsageReport } from "../../lib-live/usage";
import { api } from "./http";
import type { LiveAccess } from "./LiveCalls";
import { Heading, InlineLink, outcomeLabel, timeStamp, type PanelProps } from "./ui";
import styles from "./Overview.module.css";

export function Overview({ data, live }: PanelProps & {live:LiveAccess}) {
  const [liveCount,setLiveCount] = useState<number | null>(null);
  const {id,name}=data.profile;
  useEffect(()=>{
    if (!live.canManageRecipients) return;
    let active=true;
    void api<LiveUsageReport>("/api/live/usage?days=30").then(report=>{
      if (active) setLiveCount(report.totals.calls);
    }).catch(()=>{
      if (active) setLiveCount(null);
    });
    return ()=>{active=false;};
  },[id,live.canManageRecipients]);

  const hasAgent=data.agents.length>0;
  const hasResult=data.calls.length>0 || (liveCount ?? 0)>0;
  const step=hasAgent ? hasResult ? 2 : 1 : 0;
  const practiceHref=data.agents.length===1 ? "/workspace/agents?test="+encodeURIComponent(data.agents[0].id) : "/workspace/agents";
  const next=[
    {title:"Create your first voice agent",description:"Choose a language and write a short instruction, like asking a customer when they can visit.",label:"Create a voice agent",href:"/workspace/agents?new=1"},
    {title:"Try a practice call",description:"Use a sample customer to see how a call would go. CallsWins won’t dial a phone for a practice call.",label:data.agents.length===1 ? "Try a practice call" : "Choose an agent to test",href:practiceHref},
    {title:"See how your calls went",description:"Open a conversation to read the transcript and see what to do next.",label:"Review conversations",href:(liveCount ?? 0)>0 ? "/workspace/calls" : "/workspace/calls?mode=practice"},
  ][step];
  const totals = [
    { label: "Voice agents", value: data.agents.length, icon: AudioLines, href: "agents" },
    { label: "Campaigns", value: data.campaigns.length, icon: Radio, href: "campaigns" },
    { label: "Contacts", value: data.contacts.length, icon: BookUser, href: "contacts" },
    { label: "Practice calls", value: data.calls.length, icon: MessagesSquare, href: "calls?mode=practice" },
  ];
  const calls = [...data.calls].sort((a,b) => b.createdAt.localeCompare(a.createdAt)).slice(0,4);
  return <>
    <Heading title="Workspace overview" detail={"Welcome, " + (name.trim().split(/\s+/)[0] || "there") + "."}/>
    <section aria-labelledby="workspace-next-step" className={`bd-feature ${styles.nextStep}`}>
      <div><h2 id="workspace-next-step">{next.title}</h2><p>{next.description}</p>
        <Link className={`bd-btn ${styles.action}`} href={next.href}>{next.label}<ArrowRight size={15} aria-hidden="true"/></Link>
      </div>
      <ol className={styles.steps} role="list" aria-label="First call progress">
        {["Create an agent","Try a call","Review the result"].map((label,index)=><li key={label} aria-current={index===step ? "step" : undefined}>
          <span className={styles.stepNumber} aria-hidden="true">{index<step ? <Check size={13}/> : index+1}</span>
          <span>{label}{index<step && <span className="bd-sr">, complete</span>}</span>
        </li>)}
      </ol>
    </section>
    <p className={`bd-muted ${styles.liveUsage}`}><InlineLink href="/workspace/shop">{data.shop ? "Open my shop" : "Set up my shop"}</InlineLink></p>
    <div className="bd-stats">{totals.map(({ label, value, icon: Icon, href }) => <Link key={href} href={"/workspace/"+href}><div><Icon size={18}/><ArrowUpRight size={15}/></div><strong>{value}</strong><span>{label}</span></Link>)}</div>
    <section className="bd-box" aria-labelledby="recent-practice-calls"><div className="bd-box-title"><h2 id="recent-practice-calls">Recent practice calls</h2><InlineLink href="/workspace/calls?mode=practice">All practice calls</InlineLink></div>
      {calls.length ? calls.map(c => <Link key={c.id} className="bd-activity-row" href={"/workspace/calls?call=" + encodeURIComponent(c.id)}><span className="bd-avatar">{c.direction === "inbound" ? <ArrowDownLeft size={16}/> : <ArrowUpRight size={16}/>}</span><span><b>{c.name}</b><small>{c.agentName} · {timeStamp(c.createdAt)}</small></span><span className={"bd-pill "+c.outcome}>{outcomeLabel[c.outcome]}</span></Link>) :
      <div className="bd-subempty"><MessagesSquare size={24} aria-hidden="true"/><p>Practice results will appear here after your first sample call.</p></div>}</section>
    {live.canManageRecipients && liveCount!==null && <p className={`bd-muted ${styles.liveUsage}`}>
      {liveCount} live {liveCount===1 ? "call request" : "call requests"} in the last 30 days. <InlineLink href="/workspace/usage">View live usage</InlineLink>
    </p>}
  </>;
}
