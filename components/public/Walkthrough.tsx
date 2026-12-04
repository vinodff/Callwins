"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, CalendarCheck2, Check, ClipboardList, ContactRound, FileSpreadsheet, MessageSquareText, PhoneCall, Sparkles } from "lucide-react";
import { channelLinks } from "./channels";
import { SoundBars } from "./VoiceGallery";

const scenes = [
  {title:"Catch the next enquiry.",copy:"Pick up where a form submission leaves off. Give your agent a brief and keep the customer’s answers with the call.",org:"Riverstone Homes",initials:"RH",lead:"Priya Rao",channel:"Website enquiry",prompt:"Thanks for asking about the two-bedroom homes. Would Saturday work for a visit?",reply:"Yes, Saturday morning would be good.",result:"Site visit requested",field:"Preferred time",value:"Saturday morning",icon:CalendarCheck2},
  {title:"Work through your contact list.",copy:"Bring a list, choose an agent, and follow the results as each contact gets an outcome.",org:"Harbour Service",initials:"HS",lead:"Dev Shah",channel:"Renewal campaign",prompt:"Your annual plan is up for renewal. Would you like someone from our team to call?",reply:"Please call me on Friday afternoon.",result:"Callback requested",field:"Callback window",value:"Friday afternoon",icon:ClipboardList},
  {title:"Give incoming calls a home.",copy:"Rehearse how your receptionist answers questions, takes a request, and records the next step.",org:"Garden Studio",initials:"GS",lead:"Mira Sen",channel:"Inbound enquiry",prompt:"Thanks for calling the studio. What can I help you arrange today?",reply:"I’d like to book the introductory class on Monday.",result:"Class requested",field:"Requested class",value:"Monday introduction",icon:MessageSquareText},
];
export function Walkthrough() {
  const [selected,setSelected]=useState(0);
  const scene=scenes[selected];
  const ResultIcon=scene.icon;
  return <section className="tp-walkthrough" id="how-it-works"><div className="bd-container tp-section">
    <div className="tp-section-heading"><div className="tp-heading-copy"><p className="tp-kicker"><PhoneCall size={15}/> How it works</p><h2>From first hello to <em>follow-up.</em></h2><p>Explore a sample conversation for each kind of call.</p></div></div>
    <div className="tp-switches" aria-label="Call workflow">{channelLinks.map(({title,icon:Icon},i)=><button type="button" aria-pressed={i===selected} key={title} onClick={()=>setSelected(i)}><Icon size={15}/>{title}</button>)}</div>
    <div className="tp-story"><div className="tp-story-copy"><h3>{scene.title}</h3><p>{scene.copy}</p><Link href={channelLinks[selected].href} className="tp-text-link">Explore {channelLinks[selected].title.toLowerCase()} <ArrowRight size={15}/></Link></div>
    <div className="tp-stage"><div className="tp-call-card"><div className="tp-call-top"><b>{scene.initials}</b><span><strong>{scene.org}</strong><small>Sample call</small></span><PhoneCall size={16}/></div><SoundBars seed={selected+5}/><div className="tp-chat-bubble">{scene.prompt}</div><div className="tp-chat-bubble tp-caller">{scene.reply}</div></div>
    <div className="tp-result-card"><div className="tp-result-label"><Sparkles size={14}/> Call summary</div><h4>{scene.lead}</h4><p>{scene.channel}</p><div className="tp-result-line"><ResultIcon size={16}/><span>{scene.field}<strong>{scene.value}</strong></span></div><div className="tp-outcome"><Check size={13}/>{scene.result}</div></div></div></div>
  </div></section>;
}

export function PlatformDetails() {
  const features=[
    {icon:ContactRound,title:"Keep the lead with the call",body:"Add a contact, record a simulated call, then reopen the conversation from the same workspace."},
    {icon:FileSpreadsheet,title:"Bring your existing list",body:"Import contacts from a CSV, run a campaign, and download the results for your team."},
    {icon:MessageSquareText,title:"Review the actual exchange",body:"Look up a conversation by contact or outcome and read what each side said."},
  ];
  return <section className="bd-container tp-section tp-platform"><div className="tp-section-heading"><div className="tp-heading-copy"><h2>Inside your <em>calling desk.</em></h2></div></div><div className="tp-platform-grid">{features.map(({icon:Icon,title,body})=><article key={title}><Icon size={24}/><h3>{title}</h3><p>{body}</p></article>)}</div></section>;
}
