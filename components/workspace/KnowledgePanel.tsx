"use client";
import { useState } from "react";
import { createPortal } from "react-dom";
import type { Agent } from "../../lib/types";
import type { Knowledge, CommercialTopic } from "../../lib-live/knowledge-policy";
import { api, messageOf } from "./http";
import { Button, Modal, timeStamp } from "./ui";
import styles from "./KnowledgePanel.module.css";

const topics:CommercialTopic[]=["pricing","offers","refunds"];
const stamp=(ms:number)=>timeStamp(new Date(ms).toISOString());

async function readFile(file:File) {
  if (file.size>4*1024*1024) throw new Error("Use a file under 4 MB.");
  if (/\.(txt|md)$/i.test(file.name)) return file.text();
  if (!/\.pdf$/i.test(file.name)) throw new Error("Choose a PDF, TXT or Markdown file.");
  const {getDocumentProxy,extractText}=await import("unpdf");
  const pdf=await getDocumentProxy(new Uint8Array(await file.arrayBuffer()));
  try {
    if (pdf.numPages>50) throw new Error("Choose a PDF with 50 pages or fewer.");
    const {text}=await extractText(pdf);
    return text.join("\n");
  } finally { await pdf.loadingTask.destroy(); }
}

export function KnowledgePanel({agent}:{agent:Agent}) {
  const [open,setOpen]=useState(false);
  const [busy,setBusy]=useState(false);
  const [data,setData]=useState<Knowledge>();
  const [error,setError]=useState("");
  const [status,setStatus]=useState("");
  const [source,setSource]=useState("");
  const [title,setTitle]=useState("");
  const [text,setText]=useState("");
  if (!agent.product) return null;
  const url="/api/knowledge?agent="+encodeURIComponent(agent.id);
  const pending=topics.filter(t=>data?.pending[t]);
  async function run(action?:Record<string,unknown>) {
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const result=await api<Knowledge>(url,action?{...action,revision:data?.revision}:undefined);
      setData(result);
      if (action?.action==="website") setSource("");
      if (action?.action==="document") {setTitle("");setText("");}
      if (action) setStatus("Saved revision "+result.revision+".");
    } catch (err) { setError(messageOf(err)); }
    finally { setBusy(false); }
  }
  async function load(file:File) {
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const content=(await readFile(file)).trim();
      if (content.length<10 || content.includes("\0")) throw new Error("No usable text. Paste the document text instead.");
      if (content.length>48_000) throw new Error("Split this text into documents of at most 48,000 characters.");
      setTitle(file.name.slice(0,120));
      setText(content);
      setStatus("Review the text and save it to add this document.");
    } catch (err) { setError(messageOf(err)); }
    finally { setBusy(false); }
  }

  return <>
    <button type="button" className="bd-textlink bd-live-action" onClick={()=>{setOpen(true);void run();}}>
      Knowledge{pending.length>0?" · "+pending.length+" to review":""}
    </button>
    {open && createPortal(<Modal title={agent.name+" · Knowledge"} close={()=>{if (!busy) setOpen(false);}}>
      <div className={styles.panel} aria-busy={busy}>
        <div className={styles.line}>
          <span className="bd-form-note">{data ? data.documents.length+" sources · revision "+data.revision : "Agent sources"}</span>
          <Button secondary busy={busy} onClick={()=>void run()}>Refresh</Button>
        </div>
        {error && <div className="bd-alert" role="alert">{error}</div>}
        <div role="status" className="bd-form-note">{busy?"Working…":status}</div>
        {data && <>
          {pending.length>0 && <div className="bd-alert">Calls and follow-ups will withhold pending facts until you review them.</div>}
          {topics.map(topic=>{
            const diff=data.pending[topic];
            const current=data.approved[topic] ?? (topic==="pricing" ? agent.product?.answers.pricing : topic==="offers" ? agent.product?.answers.free : undefined);
            if (!diff && !data.approved[topic]) return null;
            return <section key={topic+data.revision} className={styles.card}>
              <h3>{diff?"Review ":"Approved "}{topic}</h3>
              <p className="bd-form-note">Current answer · {current||"None"}</p>
              {diff ? <>
                <details><summary>Previous source text</summary><p>{diff.before.join("\n")||"No earlier text"}</p></details>
                <details open><summary>Latest source text</summary><p>{diff.after.join("\n")||"Removed from source"}</p></details>
                <form className="bd-form" onSubmit={event=>{
                  event.preventDefault();
                  const answer=new FormData(event.currentTarget).get("answer");
                  void run({action:"approve",topic,answer});
                }}>
                  <label>Verified answer in {agent.product?.language ?? agent.language}
                    <textarea name="answer" required rows={3} minLength={3} maxLength={360} placeholder="Write exactly what the agent may say."/>
                  </label>
                  <div className={styles.line}>
                    <Button secondary disabled={busy} onClick={()=>void run({action:"reject",topic})}>Keep current</Button>
                    <Button type="submit" disabled={busy}>Approve answer</Button>
                  </div>
                </form>
              </> : data.priorAnswer?.[topic]!==undefined && <>
                <p className="bd-form-note">Previous · {data.priorAnswer[topic]||"Original product answer"}</p>
                <Button secondary disabled={busy} onClick={()=>void run({action:"restore",topic})}>Restore previous answer</Button>
              </>}
            </section>;
          })}
          {data.documents.map(doc=><section className={styles.card} key={doc.id}>
            <h3>{doc.source}</h3>
            <p className="bd-form-note">Version {doc.version} · checked {stamp(doc.checked)}</p>
            {(doc.error || (doc.kind==="website" && Date.now()-doc.checked>36*3600_000)) &&
              <div className="bd-alert">{doc.error||"Refresh overdue."} Commercial answers are paused until all website checks pass.</div>}
            <details><summary>{doc.passages.length} searchable passages</summary><p>{doc.passages.join("\n")||"Only protected facts found."}</p></details>
            <div className={styles.line}>
              {doc.kind==="website" && <Button secondary disabled={busy} onClick={()=>void run({action:"sync",id:doc.id})}>Sync now</Button>}
              <Button secondary disabled={busy} onClick={()=>void run({action:"remove",id:doc.id})}>Remove</Button>
            </div>
          </section>)}
          <form className="bd-form" onSubmit={e=>{e.preventDefault();void run({action:"website",source});}}>
            <label>Approved website page
              <input type="url" required placeholder="https://example.com/pricing" maxLength={2048} value={source} onChange={e=>setSource(e.target.value)}/>
            </label>
            <p className="bd-form-note">Use public HTTPS pages you trust. Daily sync checks each exact URL. Ordinary facts update automatically. Prices, offers and refunds require your review.</p>
            <Button disabled={busy} type="submit">Add website page</Button>
          </form>
          <form className="bd-form" onSubmit={e=>{e.preventDefault();void run({action:"document",source:title,text});}}>
            <label>Import a PDF or text file
              <input type="file" accept=".pdf,.txt,.md" disabled={busy} onChange={e=>{
                const file=e.target.files?.[0];
                if (file) void load(file);
                e.target.value="";
              }}/>
            </label>
            <label>Document name<input required value={title} maxLength={120} onChange={e=>setTitle(e.target.value)}/></label>
            <label>Review or paste text
              <textarea required minLength={10} maxLength={48_000} rows={5} value={text} onChange={e=>setText(e.target.value)}/>
            </label>
            <p className="bd-form-note">Only use public product facts. Put each fact on a new line. Saving the same name creates a new version. Only extracted text is submitted.</p>
            <Button disabled={busy} type="submit">Save document</Button>
          </form>
          {data.history.length>0 && <details><summary>Recent changes</summary>
            {data.history.map((entry,i)=><p key={i}>{stamp(entry.time)} · {entry.event}</p>)}
          </details>}
          {data.restore && <section className={styles.card}>
            <h3>Previous snapshot</h3>
            <p>{data.restore.previous.source} · version {data.restore.previous.version}</p>
            <Button secondary disabled={busy} onClick={()=>void run({action:"restore"})}>Restore source</Button>
          </section>}
        </>}
      </div>
    </Modal>,document.body)}
  </>;
}
