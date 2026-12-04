"use client";
import { useState, type FormEvent } from "react";
import { Clock3, Download, Pause, Pencil, Play, Plus, Radio, RotateCw, Users } from "lucide-react";
import type { Campaign, ContactInput } from "../../lib/types";
import { parseRows } from "./csv";
import { messageOf } from "./http";
import { matchesContactSearch, SearchBox } from "./Records";
import { Button, downloadCsv, Empty, Heading, InlineLink, Modal, timeStamp, type PanelProps } from "./ui";

type Editor = "new" | Campaign | null;
const hour = (val: number) => String(val).padStart(2, "0") + ":00";
const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export function Campaigns({ data, mutate, busy, campaignWorker }: PanelProps & {campaignWorker:boolean}) {
  const [editor,setEditor] = useState<Editor>(null);
  return <><Heading title="Campaigns" detail="Work through a list of contacts with a dedicated voice agent."><Button onClick={() => setEditor("new")} disabled={!data.agents.length}><Plus size={16}/>New campaign</Button></Heading>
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
    {editor && <Modal title={editor === "new" ? "New campaign" : "Edit campaign"} close={() => setEditor(null)}><CampaignEditor data={data} mutate={mutate} busy={busy} existing={editor === "new" ? null : editor} close={() => setEditor(null)}/></Modal>}</>;
}
function CampaignEditor({ data, mutate, busy, existing, close }: PanelProps & {existing: Campaign | null; close:()=>void}) {
  const [raw,setRaw] = useState("");
  const [error,setError] = useState("");
  const [nameCol,setNameCol] = useState(0);
  const [phoneCol,setPhoneCol] = useState(1);
  const [source,setSource] = useState("csv");
  const [checked,setChecked] = useState<string[]>([]);
  const [findContact,setFindContact] = useState("");
  const savedContacts=data.contacts.filter(c=>!c.dnd && matchesContactSearch(c.name,c.phone,findContact));
  let rows: string[][] = [], invalid = "";
  try { rows = parseRows(raw); } catch (e) { invalid = messageOf(e); }
  const headers = rows[0] || [];
  function setCsv(text: string) {
    setError(""); setRaw(text);
    try {
      const h = parseRows(text)[0] || [];
      const n = h.findIndex(c => /name|^contact$/i.test(c));
      const p = h.findIndex(c => /phone|mobile|\btel\b|^number$/i.test(c.replaceAll("_"," ")));
      setNameCol(n >= 0 && n!==p ? n : p===0 ? 1 : 0);
      setPhoneCol(p >= 0 ? p : n===1 ? 0 : 1);
    } catch { /* The input error is displayed under the preview. */ }
  }
  async function save(event:FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError("");
    const f = new FormData(event.currentTarget);
    const fields = {name:String(f.get("name")),channels:Number(f.get("channels")), startHour:Number(f.get("startHour")),endHour:Number(f.get("endHour")), days:f.getAll("days").map(Number), holidays:String(f.get("holidays") || "").split(/[,\s]+/).filter(Boolean), retryDelays:f.getAll("retryDelays").map(Number)};
    if (!fields.days.length) {setError("Select at least one calling day.");return;}
    if (fields.startHour >= fields.endHour) {setError("Closing hour must be later than opening hour.");return;}
    if (existing) { if (await mutate({type:"campaign.edit",id:existing.id,...fields},"Campaign updated.")) close(); return; }
    let contacts:ContactInput[];
    if (source === "csv") {
      if (invalid) return;
      if (rows.length < 2 || nameCol === phoneCol) {setError("Include a header and at least one contact with distinct name and phone columns.");return;}
      if (rows.length > 2001) {setError("Import at most 2,000 contacts per campaign.");return;}
      const dataRows=rows.slice(1);
      const incomplete=dataRows.findIndex(row=>!row[nameCol] || !row[phoneCol]);
      if (incomplete!==-1) {setError("Enter a name and phone number for contact " + (incomplete+1) + ".");return;}
      if (dataRows.some(row=>row.some((value,index)=>!!value && !headers[index] && index!==nameCol && index!==phoneCol))) {
        setError("Give each populated custom column a heading.");
        return;
      }
      const custom = headers.map((key,index) => ({key:key.trim().toLowerCase().replace(/\s+/g,"_"),index})).filter(({key,index})=>key && index!==nameCol && index!==phoneCol);
      if (new Set(custom.map(col=>col.key)).size!==custom.length) {setError("Each custom column needs a unique heading.");return;}
      contacts = dataRows.map(row => ({
        name:row[nameCol],
        phone:row[phoneCol].replace(/^'(?=\+)/,""),
        ...(custom.length ? {variables:Object.fromEntries(custom.map(({key,index})=>[key,row[index] || ""]))} : {}),
      }));
    } else contacts = data.contacts.filter(c => !c.dnd && checked.includes(c.id)).map(({name,phone})=>({name,phone}));
    if (!contacts.length || contacts.length > 2000) {setError("Select between 1 and 2,000 contacts.");return;}
    if (await mutate({type:"campaign.create",agentId:String(f.get("agent")),contacts,skipRecentDays:Number(f.get("skipRecentDays")),...fields},"Campaign saved.")) close();
  }
  return <form className="bd-form" onSubmit={save}><label>Campaign name<input name="name" defaultValue={existing?.name || ""} maxLength={100} required placeholder="e.g. December enquiries"/></label>
    {!existing && <><label>Voice agent<select name="agent" required>{data.agents.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
    <label>Contact source<select value={source} onChange={e=>setSource(e.target.value)}><option value="csv">Upload or paste a CSV</option><option value="saved">Saved contacts</option></select></label>
    {source === "csv" ? <><div className="bd-file"><label>Upload CSV<input type="file" accept=".csv,.tsv,text/csv,text/tab-separated-values" onChange={async e => { const file = e.target.files?.[0]; if (!file) return; if(file.size > 80000){setCsv("");setError("Use a CSV smaller than 80 KB.");return;} try {setCsv(await file.text());} catch {setCsv("");setError("Unable to read this file.");} }}/></label><button type="button" className="bd-textlink" onClick={()=>downloadCsv("callswins-sample.csv",[["name","phone"],["Sample customer","+12025550101"]])}><Download size={14}/>Sample CSV</button></div>
    <label>Or paste contacts<textarea value={raw} onChange={e=>setCsv(e.target.value)} maxLength={80000} rows={3} placeholder={"name,phone\nSample customer,+12025550101"}/></label>
    {headers.length > 1 && <><div className="bd-grid2">{(["Name column","Phone column"] as const).map((label,i) => <label key={label}>{label}<select value={i ? phoneCol : nameCol} onChange={e => (i ? setPhoneCol : setNameCol)(Number(e.target.value))}>{headers.map((h,n)=><option key={n} value={n}>{h || "Column " + (n+1)}</option>)}</select></label>)}</div><small className="bd-muted"><Users size={13}/> {Math.max(0,rows.length-1)} contacts in preview</small></>}
    {headers.length > 2 && <p className="bd-form-note">Additional columns become brief variables. Use a header such as <code>area</code> as <code>{"{area}"}</code> in the agent brief.</p>}
    {invalid && <div className="bd-alert" role="alert">{invalid}</div>}</> : <><SearchBox value={findContact} onChange={setFindContact} placeholder="Search saved contacts"/><div className="bd-picklist">{savedContacts.length ? savedContacts.map(c => <label key={c.id}><input type="checkbox" checked={checked.includes(c.id)} onChange={e => setChecked(e.target.checked ? [...checked,c.id] : checked.filter(id=>id!==c.id))}/>{c.name} · {c.phone}</label>) : <span>{findContact.trim() ? "No matching eligible contacts." : "No eligible saved contacts."}</span>}</div>{checked.length>0 && <small role="status">{checked.length} selected</small>}</>}</>}
    <div className="bd-grid2"><label>Opening hour (IST)<input name="startHour" type="number" min={0} max={23} required defaultValue={existing?.startHour ?? 0}/></label><label>Closing hour (IST)<input name="endHour" type="number" min={1} max={24} required defaultValue={existing?.endHour ?? 24}/></label></div>
    <div className="bd-grid2"><label>Parallel channels<input name="channels" type="number" min={1} max={25} required defaultValue={existing?.channels ?? 1}/></label>{!existing && <label>Skip calls in last N days<input name="skipRecentDays" type="number" min={0} max={365} required defaultValue={0}/></label>}</div>
    <fieldset className="bd-days"><legend>Calling days (IST)</legend>{weekdays.map((day,i) => <label key={day}><input type="checkbox" name="days" value={i} defaultChecked={!existing?.days || existing.days.includes(i)}/>{day}</label>)}</fieldset>
    <label>Holiday dates to skip<input name="holidays" defaultValue={existing?.holidays?.join(", ")} placeholder="YYYY-MM-DD, YYYY-MM-DD"/></label>
    <fieldset className="bd-days"><legend>Retry unanswered calls after</legend>{[[30,"30 minutes"],[120,"2 hours"],[1440,"1 day"]].map(([value,label])=><label key={value}><input name="retryDelays" value={value} type="checkbox" defaultChecked={existing?.retryDelays?.includes(Number(value)) || false}/>{label}</label>)}</fieldset>
    {error && <div className="bd-alert" role="alert">{error}</div>}
    <div className="bd-actions"><Button secondary onClick={close}>Cancel</Button><Button type="submit" busy={busy}>{existing ? "Save changes" : "Create campaign"}</Button></div></form>;
}
