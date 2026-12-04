"use client";
import { useRef, useState, type FormEvent } from "react";
import { Plus, Search, Zap } from "lucide-react";
import { canonicalPhone } from "../../lib/phone";
import type { Contact } from "../../lib/types";
import { messageOf } from "./http";
import { Button, Empty, Heading, Modal, type PanelProps } from "./ui";
import { submitLead } from "./Leads";

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (s: string) => void; placeholder: string }) {
  return <label className="bd-search"><Search size={16}/><input aria-label={placeholder} placeholder={placeholder} value={value} onChange={e => onChange(e.target.value)}/></label>;
}

export function matchesContactSearch(name: string, phone: string, query: string) {
  const term=query.trim().toLowerCase();
  if ((name+" "+phone).toLowerCase().includes(term)) return true;
  if (!/^[+\d\s().-]+$/.test(term)) return false;
  const digits=term.replace(/\D/g,"");
  return (digits!=="" && phone.replace(/\D/g,"").includes(digits)) || canonicalPhone(term)===phone;
}

export function Contacts({ data, mutate, busy }: PanelProps) {
  const [search, setSearch] = useState("");
  const [add, setAdd] = useState(false);
  const [lead, setLead] = useState<Contact | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const leadAttempt = useRef({fields:"",key:""});
  const contacts = data.contacts.filter(c => matchesContactSearch(c.name,c.phone,search));
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    if (await mutate({type:"contact.add", name:String(form.get("name")), phone:String(form.get("phone"))}, "Contact saved.")) setAdd(false);
  }
  async function simulate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!lead || working) return;
    const agent = String(new FormData(event.currentTarget).get("agent"));
    setWorking(true); setError("");
    try {
      const fields=JSON.stringify([agent,lead.id]);
      if (leadAttempt.current.fields!==fields) leadAttempt.current={fields,key:crypto.randomUUID()};
      const result=await submitLead(agent,data.leadSecret,leadAttempt.current.key,{name:lead.name,phone:lead.phone,variables:{source:"Saved contact"}});
      window.location.assign("/workspace/calls?call="+encodeURIComponent(result.callId));
    } catch (e) { setError(messageOf(e)); setWorking(false); }
  }
  return <><Heading title="Contacts" detail="Manage your calling list and contact preferences."><Button onClick={() => setAdd(true)}><Plus size={16}/>Add contact</Button></Heading>
    <div className="bd-box"><div className="bd-tools"><SearchBox value={search} onChange={setSearch} placeholder="Find a name or number"/><span className="bd-count">{contacts.length} contacts</span></div>
      {contacts.length ? <div className="bd-table-scroll"><table className="bd-table"><thead><tr><th>Name</th><th>Phone</th><th>Do not disturb</th><th>Instant lead</th></tr></thead><tbody>{contacts.map(c => <tr key={c.id}><td><b>{c.name}</b></td><td>{c.phone}</td><td><label className="bd-switch"><input aria-label={"Do not disturb for " + c.name} type="checkbox" checked={c.dnd} disabled={busy} onChange={e => void mutate({type:"contact.dnd",id:c.id,dnd:e.target.checked}, "Contact preference updated.")}/><span/>{c.dnd ? "On" : "Off"}</label></td><td><button className="bd-textlink" disabled={c.dnd || !data.agents.length} title={!data.agents.length ? "Create an agent to run a simulation" : undefined} onClick={() => { setError(""); setLead(c); }}><Zap size={14}/>Simulate lead</button></td></tr>)}</tbody></table></div> : <Empty title={search ? "No matching contacts" : "Your contact list is empty"} detail={search ? "Try another name or number." : "Add a contact or import a CSV when creating a campaign."}/>}</div>
    {add && <Modal title="Add contact" close={() => setAdd(false)}><form onSubmit={save} className="bd-form"><label>Contact name<input name="name" autoFocus maxLength={80} required/></label><label>Phone number<input name="phone" type="tel" maxLength={25} required placeholder="+91 90000 00000"/></label><div className="bd-actions"><Button secondary onClick={() => setAdd(false)}>Cancel</Button><Button type="submit" busy={busy}>Save contact</Button></div></form></Modal>}
    {lead && <Modal title="Simulate instant lead" close={() => setLead(null)}><p className="bd-form-note">Submit {lead.name} through your lead intake endpoint and generate a simulated conversation.</p><form onSubmit={simulate} className="bd-form"><label>Voice agent<select name="agent">{data.agents.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>{error && <p className="bd-alert" role="alert">{error}</p>}<div className="bd-actions"><Button type="submit" busy={working}>Submit test lead</Button></div></form></Modal>}
  </>;
}
