"use client";
import { useRef, useState } from "react";
import { ArrowRight, CheckCircle2 } from "lucide-react";

export function InquiryForm({ partner = false }: { partner?: boolean }) {
  const [status, setStatus] = useState<"idle"|"busy"|"done">("idle");
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState("");
  const requestId = useRef("");
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(status === "busy") return;
    setError(""); setStatus("busy");
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    requestId.current ||= crypto.randomUUID();
    try {
      const response = await fetch("/api/requests", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({...fields, kind:partner ? "partner" : "contact", id:requestId.current}) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Saving failed. Please try again.");
      setReceipt(data.id.slice(0,8).toUpperCase()); setStatus("done");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to reach the server."); setStatus("idle"); }
  }
  if(status === "done") return <div className="mk-confirm" role="status"><CheckCircle2 size={32}/><h2>{partner ? "Application saved" : "Enquiry saved"}</h2><p>Your reference is <strong>{receipt}</strong>. Your details are stored in this installation’s request inbox.</p><a className="mk-link" href="/signup">Explore the workspace <ArrowRight size={16}/></a></div>;
  return <form className="mk-form mk-inquiry" onSubmit={submit} onChange={()=>{requestId.current="";}}>
    <h2>{partner ? "Agency application" : "Tell us about your team"}</h2>
    <div className="mk-fields">
      <label>Full name<input name="name" required autoComplete="name" maxLength={100}/></label>
      <label>{partner ? "Agency name" : "Business name"}<input name="business" required autoComplete="organization" maxLength={160}/></label>
      <label>Work email<input name="email" required type="email" autoComplete="email" maxLength={254}/></label>
      <label>Phone number<input name="phone" required type="tel" autoComplete="tel" minLength={7} maxLength={22} placeholder="+91"/></label>
      {partner ? <><label>Website or social profile<input name="website" required maxLength={300}/></label><label>Location<input name="location" required maxLength={120}/></label></> :
      <><label>Industry<select required name="industry" defaultValue=""><option value="" disabled>Select industry</option>{["Education","Real estate","Healthcare","Commerce","Financial services","Other"].map(x=><option key={x}>{x}</option>)}</select></label><label>Team size<select name="teamSize" defaultValue="1–10">{["1–10","11–50","51–200","201+"].map(x=><option key={x}>{x}</option>)}</select></label></>}
    </div>
    {partner ? <><label>Services you offer<input name="services" required maxLength={300}/></label><div className="mk-fields"><label>Active clients<select name="clients">{["0–5","6–10","11–25","26–50","51+"].map(x=><option key={x}>{x}</option>)}</select></label><label>Experience with voice agents<select name="experience">{["Exploring","Have built a pilot","Operate voice agents"].map(x=><option key={x}>{x}</option>)}</select></label></div></> : <label>Estimated calls per month<select name="volume">{["Under 1,000","1,000–10,000","10,000–50,000","50,000+"].map(x=><option key={x}>{x}</option>)}</select></label>}
    <label>{partner ? "How would you introduce voice agents to your clients?" : "What should your voice agent do?"}<textarea name="message" rows={4} minLength={10} maxLength={2000} required/></label>
    {partner && <label className="mk-check"><input type="checkbox" name="consent" value="yes" required/> I agree to the <a href="/terms">terms</a> and <a href="/privacy">privacy notice</a>.</label>}
    {error && <p role="alert">{error}</p>}
    <button className="mk-cta" disabled={status === "busy"}>{status === "busy" ? "Saving…" : partner ? "Submit application" : "Submit enquiry"}<ArrowRight size={16}/></button>
    <small>This form saves a request in the product inbox.</small>
  </form>;
}
