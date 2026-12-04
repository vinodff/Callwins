import Link from "next/link";
import { ArrowDownLeft, ArrowRight, ArrowUpRight, AudioLines, BookUser, MessagesSquare, Plus, Radio } from "lucide-react";
import { Heading, InlineLink, outcomeLabel, timeStamp, type PanelProps } from "./ui";

export function Overview({ data }: PanelProps) {
  const totals = [
    { label: "Voice agents", value: data.agents.length, icon: AudioLines, href: "agents" },
    { label: "Campaigns", value: data.campaigns.length, icon: Radio, href: "campaigns" },
    { label: "Contacts", value: data.contacts.length, icon: BookUser, href: "contacts" },
    { label: "Conversations", value: data.calls.length, icon: MessagesSquare, href: "calls" },
  ];
  const calls = [...data.calls].sort((a,b) => b.createdAt.localeCompare(a.createdAt)).slice(0,4);
  return <>
    <Heading title="Workspace overview" detail={"Welcome back, " + data.profile.name.split(" ")[0] + "."}><Link className="bd-btn bd-primary" href="/workspace/agents?new=1"><Plus size={16}/>New agent</Link></Heading>
    <div className="bd-stats">{totals.map(({ label, value, icon: Icon, href }) => <Link key={href} href={"/workspace/"+href}><div><Icon size={18}/><ArrowUpRight size={15}/></div><strong>{value}</strong><span>{label}</span></Link>)}</div>
    <section className="bd-feature"><div><span className="bd-eyebrow"><span className="bd-dot"/>Voice studio</span><h2>{data.agents.length ? "Take your agent for a test call." : "Your first voice agent starts here."}</h2><p>{data.agents.length ? "Try an inbound or outbound conversation and review the transcript." : "Describe the job, select a voice and try a simulated conversation."}</p><Link className="bd-feature-link" href={data.agents.length ? "/workspace/agents" : "/workspace/agents?new=1"}>{data.agents.length ? "Open voice agents" : "Create an agent"}<ArrowRight size={15}/></Link></div>
      <div className="bd-disc" aria-hidden><div/><div/><div/><div/><span><AudioLines size={45}/></span></div></section>
    <section className="bd-box"><div className="bd-box-title"><h2>Recent conversations</h2><InlineLink href="/workspace/calls">View all</InlineLink></div>
      {calls.length ? calls.map(c => <Link key={c.id} className="bd-activity-row" href={"/workspace/calls?call=" + encodeURIComponent(c.id)}><span className="bd-avatar">{c.direction === "inbound" ? <ArrowDownLeft size={16}/> : <ArrowUpRight size={16}/>}</span><span><b>{c.name}</b><small>{c.agentName} · {timeStamp(c.createdAt)}</small></span><span className={"bd-pill "+c.outcome}>{outcomeLabel[c.outcome]}</span></Link>) :
      <div className="bd-subempty"><MessagesSquare size={24}/><p>Your first completed simulation will appear here.</p></div>}</section>
  </>;
}
