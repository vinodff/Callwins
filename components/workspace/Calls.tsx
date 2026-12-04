"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, ChevronRight, Download, Square, Volume2 } from "lucide-react";
import { outcomes, type Call, type Direction, type Outcome } from "../../lib/types";
import { Button, downloadCsv, duration, Empty, Heading, InlineLink, Modal, outcomeLabel, timeStamp, type PanelProps } from "./ui";
import { SearchBox } from "./Records";
import { LiveHistory } from "./LiveCalls";

export function Calls({ data,liveEnabled }: PanelProps & {liveEnabled:boolean}) {
  const [search,setSearch] = useState("");
  const [outcome,setOutcome] = useState<Outcome | "">("");
  const [direction,setDirection] = useState<Direction | "">("");
  const [campaign,setCampaign] = useState("");
  const [detail,setDetail] = useState("");
  useEffect(() => { const p = new URLSearchParams(window.location.search); setDetail(p.get("call") || ""); setCampaign(p.get("campaign") || ""); }, []);
  const filtered = data.calls.filter(c => (!outcome || c.outcome === outcome) && (!direction || c.direction === direction) && (!campaign || c.campaignId === campaign) && (c.name + " " + c.phone + " " + c.agentName + " " + c.summary).toLowerCase().includes(search.trim().toLowerCase())).sort((a,b) => b.createdAt.localeCompare(a.createdAt));
  const call = data.calls.find(c => c.id === detail);
  function exportFile() { downloadCsv("callswins-conversations.csv", [["Contact","Phone","Agent","Direction","Language","Outcome","Date","Seconds","Source","Mode","Summary"], ...filtered.map(c => [c.name,c.phone,c.agentName,c.direction,c.language,outcomeLabel[c.outcome],c.createdAt,c.duration,c.source,"Simulated",c.summary])]); }
  return <><Heading title="Conversations" detail="Review call outcomes and read the conversation behind each result."><Button secondary disabled={!filtered.length} onClick={exportFile}><Download size={16}/>Export CSV (simulations)</Button></Heading>
    <LiveHistory enabled={liveEnabled}/>
    {liveEnabled && <h2 className="bd-simulation-heading">Simulated conversations</h2>}
    <div className="bd-box"><div className="bd-tools"><SearchBox value={search} onChange={setSearch} placeholder="Search conversations"/><select aria-label="Filter by outcome" value={outcome} onChange={e => setOutcome(e.target.value as Outcome | "")}><option value="">All outcomes</option>{outcomes.map(o => <option key={o} value={o}>{outcomeLabel[o]}</option>)}</select><select aria-label="Filter by direction" value={direction} onChange={e => setDirection(e.target.value as Direction | "")}><option value="">All directions</option><option value="inbound">Inbound</option><option value="outbound">Outbound</option></select>
    {data.campaigns.length > 0 && <select aria-label="Filter by campaign" value={campaign} onChange={e => setCampaign(e.target.value)}><option value="">All campaigns</option>{data.campaigns.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}</div>
    {filtered.length ? <div className="bd-table-scroll"><table className="bd-table"><thead><tr><th>Contact</th><th>Agent</th><th>Outcome</th><th>Duration</th><th>Time</th><th><span className="bd-sr">Details</span></th></tr></thead><tbody>{filtered.map(c => <tr key={c.id}><td><button className="bd-record" onClick={() => setDetail(c.id)}><span className="bd-avatar">{c.direction === "inbound" ? <ArrowDownLeft size={16}/> : <ArrowUpRight size={16}/>}</span><span><b>{c.name}</b><small>{c.phone}</small></span></button></td><td>{c.agentName}</td><td><span className={"bd-pill "+c.outcome}>{outcomeLabel[c.outcome]}</span></td><td>{duration(c.duration)}</td><td>{timeStamp(c.createdAt)}</td><td><button className="bd-icon" aria-label={"View conversation with " + c.name} onClick={() => setDetail(c.id)}><ChevronRight size={16}/></button></td></tr>)}</tbody></table></div> : <Empty title={data.calls.length ? "No matching conversations" : "No conversations yet"} detail={data.calls.length ? "Change a filter or search for another contact." : "Run a test call or start a campaign to see the results here."} action={!data.calls.length && <InlineLink href="/workspace/agents">Open voice agents</InlineLink>}/>}</div>
    {call && <Modal title="Conversation details" close={() => setDetail("")}><CallDetail c={call} previous={id => setDetail(id)}/></Modal>}</>;
}
function CallDetail({ c, previous }: { c: Call; previous: (id:string)=>void }) {
  const [playing,setPlaying] = useState(false);
  const [audioError,setAudioError] = useState("");
  const playback = useRef(0);
  useEffect(() => {
    setPlaying(false);setAudioError("");
    return () => { playback.current++; window.speechSynthesis?.cancel(); };
  }, [c.id]);
  function speak() {
    const synth = window.speechSynthesis;
    if (!synth || !window.SpeechSynthesisUtterance) {setAudioError("This browser does not offer text-to-speech. Read the transcript below.");return;}
    playback.current++; synth.cancel(); setAudioError("");
    if (playing) {setPlaying(false);return;}
    const locale = {English:"en-IN",Hindi:"hi-IN",Tamil:"ta-IN",Telugu:"te-IN",Kannada:"kn-IN",Malayalam:"ml-IN",Marathi:"mr-IN"}[c.language];
    const available = synth.getVoices();
    const voice = available.find(v => v.lang.toLowerCase().startsWith(locale.slice(0,2)));
    if (available.length && !voice) {setAudioError("This device has no " + c.language + " voice installed. Read the transcript below.");return;}
    const run = playback.current;
    const line = new SpeechSynthesisUtterance(c.transcript.map(t => t.text).join(" ... "));
    line.lang=locale; if (voice) line.voice=voice;
    line.onend=()=>{if (playback.current===run) setPlaying(false);};
    line.onerror=()=>{if (playback.current===run) {setPlaying(false);setAudioError("Speech playback is unavailable on this device. The transcript is shown below.");}};
    setPlaying(true); synth.speak(line);
  }
  return <div className="bd-detail"><div className="bd-between"><h3>{c.name}</h3><span className={"bd-pill "+c.outcome}>{outcomeLabel[c.outcome]}</span></div><p className="bd-muted">{c.phone} · {timeStamp(c.createdAt)}</p>
    <dl className="bd-facts">{Object.entries({Agent:c.agentName,Language:c.language,Direction:c.direction,Duration:duration(c.duration),Source:c.leadSource || c.source,Mode:"Simulated"}).map(([k,v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    <h4>Summary</h4><p>{c.summary}</p>{c.brief && <details className="bd-hook"><summary>Agent brief used</summary><p>{c.brief}</p></details>}<h4>Transcript</h4>{c.transcript.length ? <><button className="bd-textlink" onClick={speak}>{playing ? <Square size={14}/> : <Volume2 size={14}/>} {playing ? "Stop reading" : "Read aloud with device voice"}</button>{audioError && <p role="status" className="bd-form-note">{audioError}</p>}<ol className="bd-transcript">{c.transcript.map((line,i) => <li key={i}><b>{line.speaker}</b><p>{line.text}</p></li>)}</ol></> : <p className="bd-muted">This call has no spoken exchange.</p>}
    {!!c.actions?.length && <><h4>Simulated actions</h4><ul className="bd-receipts">{c.actions.map((action,i) => <li key={i}><b>{action.type}</b> · {action.detail}</li>)}</ul></>}
    {c.previousCallId && <button className="bd-textlink" onClick={() => previous(c.previousCallId!)}>View previous conversation</button>}
    {c.webhook && <details className="bd-hook"><summary>Signed webhook preview</summary><p>Generated locally for this simulated event. Delivery is disabled.</p><small>Signature</small><pre>{c.webhook.signature}</pre><small>Payload</small><pre>{c.webhook.payload}</pre></details>}</div>;
}
