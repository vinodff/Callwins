"use client";
import { useEffect, useState } from "react";
import { Eye, EyeOff, KeyRound } from "lucide-react";
import { api, messageOf } from "./http";
import { Button, Heading, InlineLink, Modal, type PanelProps } from "./ui";

export function Settings({ data, mutate, busy }: PanelProps) {
  const [name,setName] = useState(data.profile.name);
  const [reveal,setReveal] = useState(false);
  const [rotate,setRotate] = useState(false);
  const [agent,setAgent] = useState(data.agents[0]?.id || "");
  const [origin,setOrigin] = useState("");
  const [mode,setMode] = useState("");
  const [passwordChange,setPasswordChange] = useState(false);
  const [passwordOpen,setPasswordOpen] = useState(false);
  const [passwordBusy,setPasswordBusy] = useState(false);
  const [passwordError,setPasswordError] = useState("");
  const [passwordNotice,setPasswordNotice] = useState("");
  useEffect(() => { setOrigin(window.location.origin); void api<{mode:string;capabilities?:{passwordChange:boolean}}>("/api/auth/me").then(r => {setMode(r.mode);setPasswordChange(!!r.capabilities?.passwordChange);}).catch(() => {}); }, []);
  return <><Heading title="Settings" detail="Update your profile and connect your lead sources."/><div className="bd-settings">
    <section className="bd-box bd-padded"><h2>Workspace profile</h2><form className="bd-form" onSubmit={async e => { e.preventDefault(); await mutate({type:"profile.save",name}, "Profile updated."); }}>
      <label>Display name<input value={name} onChange={e => setName(e.target.value)} required maxLength={80}/></label>
      <div className="bd-field-read"><small>Account</small><b>{data.profile.email || "Guest workspace"}</b></div>
      {mode && <div className="bd-field-read"><small>Storage</small><b>{mode === "local" ? "Local development database" : "Supabase"}</b></div>}
      <div><Button type="submit" busy={busy} disabled={name.trim() === data.profile.name}>Save profile</Button></div></form>
      {passwordChange && <div className="bd-password"><Button secondary onClick={()=>{setPasswordError("");setPasswordNotice("");setPasswordOpen(true);}}>Change password</Button>{passwordNotice && <p role="status" className="bd-notice">{passwordNotice}</p>}</div>}</section>
    <section className="bd-box bd-padded"><h2>Lead intake API</h2><p className="bd-muted">Send callback requests, property enquiries or practice leads from your website or CRM.</p>
      {data.agents.length ? <div className="bd-form"><label>Voice agent<select value={agent} onChange={e => setAgent(e.target.value)}>{data.agents.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
      <label>Endpoint<input readOnly value={origin+"/api/leads/"+agent}/></label><label htmlFor="lead-secret">Lead secret</label><div className="bd-secret"><input id="lead-secret" readOnly type={reveal ? "text" : "password"} value={data.leadSecret}/><button className="bd-icon" aria-label={reveal ? "Hide secret" : "Show secret"} onClick={() => setReveal(!reveal)}>{reveal ? <EyeOff size={17}/> : <Eye size={17}/>}</button></div>
      <p className="bd-form-note">Send a POST request with JSON fields <code>name</code> and <code>phone</code>. Set the <code>X-Lead-Secret</code> header to your lead secret.</p>
      <p className="bd-form-note">To save a request in Instant leads, include <code>mode: "callback"</code>, <code>permissionToCall: true</code> and a unique <code>Idempotency-Key</code> header per submission. Reuse the same key on retry. This saves the lead without dialing. Keep your lead secret on your server.</p>
      {data.agents.some(item=>item.id===agent && item.property) && <p className="bd-form-note">For property enquiries, include <code>mode: "property-enquiry"</code> and <code>permissionToCall: true</code>, and supply a unique <code>Idempotency-Key</code> header for each form submission. Send the request from your server so the secret stays private.</p>}
      <div><Button secondary onClick={() => setRotate(true)}><KeyRound size={15}/>Rotate secret</Button></div></div> : <InlineLink href="/workspace/agents?new=1">Create an agent to connect a lead source</InlineLink>}</section>
    </div>{rotate && <Modal title="Rotate lead secret?" close={() => setRotate(false)}><p className="bd-form-note">Existing integrations will need the new secret before they can submit another lead.</p><div className="bd-actions"><Button secondary onClick={() => setRotate(false)}>Cancel</Button><Button busy={busy} onClick={async () => { if (await mutate({type:"integration.rotate"}, "Lead secret rotated.")) {setReveal(false);setRotate(false);} }}>Rotate secret</Button></div></Modal>}
    {passwordOpen && <Modal title="Change password" close={()=>setPasswordOpen(false)}><form className="bd-form" onSubmit={async e=>{e.preventDefault();const form=Object.fromEntries(new FormData(e.currentTarget));setPasswordError("");setPasswordBusy(true);try {const r=await api<{message:string}>("/api/auth/change-password",form);setPasswordNotice(r.message);setPasswordOpen(false);} catch(err){setPasswordError(messageOf(err));} finally {setPasswordBusy(false);}}}>
      <label>Current password<input name="currentPassword" type="password" autoComplete="current-password" required maxLength={128}/></label><label>New password<input name="password" type="password" autoComplete="new-password" required minLength={8} maxLength={128}/></label>{passwordError && <p role="alert" className="bd-alert">{passwordError}</p>}<div className="bd-actions"><Button type="submit" busy={passwordBusy}>Update password</Button></div></form></Modal>}</>;
}
