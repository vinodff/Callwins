"use client";
import { useState } from "react";
import { ArrowRight, AudioLines, Check, CircleCheck, List, PhoneIncoming, Zap } from "lucide-react";
import { flows } from "@/lib/catalog";

const scenes = {
  "instant-leads": [
    ["Website enquiry", "Asha Kulkarni", "Preferred area", "Pune", "Request", "Site viewing"],
    ["Outbound simulation", "Asha Kulkarni", "Agent", "Mira", "Question", "When can you visit?"],
    ["Conversation record", "Callback requested", "Next step", "Arrange a viewing", "Source", "Website enquiry"],
  ],
  campaigns: [
    ["Campaign contacts", "Winter follow-ups", "Contact list", "enquiries.csv", "Imported", "24 contacts"],
    ["Batch simulation", "Campaign running", "Progress", "12 of 24", "Channels", "3 active"],
    ["Campaign results", "Batch complete", "Interested", "8 contacts", "Callback requested", "5 contacts"],
  ],
  inbound: [
    ["Reception desk", "Incoming enquiry", "Caller", "Reva Shah", "Language", "English"],
    ["Inbound simulation", "Mira answered", "Request", "Clinic hours", "Follow-up", "Available slots"],
    ["Reception notes", "Request captured", "Call direction", "Inbound", "Next step", "Confirm appointment"],
  ],
} as const;

export function WorkflowPreview({ flow }: {flow:keyof typeof flows}) {
  const [step, setStep] = useState(0);
  const record = scenes[flow][step];
  const Icon = flow === "instant-leads" ? Zap : flow === "inbound" ? PhoneIncoming : List;
  return <section className="mk-workflow"><div><span className="mk-caption">Walkthrough</span><h2>Inside the workflow</h2>
    <div className="mk-step-list">{flows[flow].steps.map(([name,desc],i)=><button key={name} onClick={()=>setStep(i)} aria-pressed={step===i}><span className="mk-step-icon">{i < step ? <Check size={15}/> : i+1}</span><span><b>{name}</b><small>{desc}</small></span></button>)}</div></div>
    <div className="mk-preview"><div className="mk-mini"><div className="mk-mini-bar"><span><i/><i/><i/></span> CallsWins / {flows[flow].title}</div><div className="mk-mini-body" aria-live="polite"><div className="mk-icon"><Icon/></div><small>{record[0]} · example</small><h3>{record[1]}</h3><dl><div><dt>{record[2]}</dt><dd>{record[3]}</dd></div><div><dt>{record[4]}</dt><dd>{record[5]}</dd></div></dl><div className="mk-preview-status">{step === 2 ? <CircleCheck size={16}/> : <AudioLines size={16}/>} {["Ready to review","In progress","Result saved"][step]}</div></div></div>
    <button className="mk-link" onClick={()=>setStep((step+1)%3)}>{step===2 ? "Restart example" : "Next step"} <ArrowRight size={16}/></button></div>
  </section>;
}
