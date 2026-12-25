"use client";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowDownLeft, ArrowUpRight, ChevronRight, Download, Square, Volume2 } from "lucide-react";
import { outcomes, type Call, type Direction, type LiveCallView } from "../../lib/types";
import { Button, downloadCsv, duration, Empty, Heading, InlineLink, Modal, outcomeLabel, timeStamp, type PanelProps } from "./ui";
import { matchesContactSearch, SearchBox } from "./Records";
import { LiveHistory, liveStatusLabel } from "./LiveCalls";
import { api, messageOf } from "./http";

function setConversationParam(key:"call" | "live" | "campaign" | "mode" | "liveCampaign",value:string) {
  const url=new URL(window.location.href);
  if (key!=="campaign") {
    url.searchParams.delete("call");
    url.searchParams.delete("live");
  }
  if (value) url.searchParams.set(key,value);
  else url.searchParams.delete(key);
  if (key==="mode" || key==="live") url.searchParams.delete("campaign");
  if (key==="mode" || key==="campaign" || key==="call") url.searchParams.delete("liveCampaign");
  if (key==="call" || key==="campaign") url.searchParams.set("mode","practice");
  if (key==="live") url.searchParams.delete("mode");
  window.history.replaceState(null,"",url);
}

export function Calls({ data,liveEnabled }: PanelProps & {liveEnabled:boolean}) {
  const params=useSearchParams();
  const campaign=params.get("campaign") || "";
  const liveCampaign=params.get("liveCampaign") || "";
  const detail=params.get("call") || "";
  const liveDetail=detail ? "" : params.get("live") || "";
  const practice=!!detail || (!liveDetail && (params.get("mode")==="practice" || !!campaign));
  const [search,setSearch] = useState("");
  const [outcome,setOutcome] = useState("");
  const [direction,setDirection] = useState<Direction | "">("");
  const [liveCalls,setLiveCalls] = useState<LiveCallView[]>([]);
  const [historyLoading,setHistoryLoading]=useState(true);
  const [historyError,setHistoryError]=useState("");
  const [historyAttempt,setHistoryAttempt]=useState(0);
  useEffect(()=>{
    let current=true;
    void api<{calls:LiveCallView[]}>("/api/live").then(result=>{
      if (current) setLiveCalls(result.calls);
    }).catch(error=>{
      if (current) setHistoryError(messageOf(error));
    }).finally(()=>{
      if (current) setHistoryLoading(false);
    });
    return ()=>{current=false;};
  },[historyAttempt]);
  function loadHistory() {
    setHistoryLoading(true);
    setHistoryError("");
    setHistoryAttempt(attempt=>attempt+1);
  }
  const setDetail=(id:string)=>setConversationParam("call",id);
  const query=search.trim().toLowerCase();
  const activeCampaign=data.campaigns.some(c=>c.id===campaign) ? campaign : "";
  const matchesText = (call:Call | LiveCallView,extra:string) => matchesContactSearch(call.name,call.phone,query) || `${call.agentName} ${call.summary || ""} ${extra}`.toLowerCase().includes(query) || call.transcript.some(line=>line.text.toLowerCase().includes(query));
  const filtered = practice ? data.calls.filter(c => (!outcome || c.outcome === outcome) && (!direction || c.direction === direction) && (!activeCampaign || c.campaignId === activeCampaign) && matchesText(c,c.leadSource || c.source)).sort((a,b) => b.createdAt.localeCompare(a.createdAt)) : [];
  const visibleLive = practice ? [] : liveCalls.filter(c => (!liveCampaign || c.campaignId===liveCampaign) && (!outcome || outcome===`live:${c.status}`) && matchesText(c,`${liveStatusLabel[c.status]} ${c.campaignName || ""} ${c.callerId || ""} ${c.review?.summary || ""} ${c.review?.nextStep || ""}`));
  const call = data.calls.find(c => c.id === detail);
  const hasResults=filtered.length>0 || visibleLive.length>0;
  const hasHistory=practice ? data.calls.length>0 : liveCalls.length>0;
  const filteredView=!!(search || outcome || direction || activeCampaign || liveCampaign);
  function resetFilters() {
    setSearch("");
    setOutcome("");
    setDirection("");
  }
  function clearFilters() {
    resetFilters();
    if (practice && campaign) setConversationParam("campaign","");
    if (!practice && liveCampaign) setConversationParam("liveCampaign","");
  }
  function showPractice(show:boolean) {
    if (practice===show) return;
    resetFilters();
    setConversationParam("mode",show ? "practice" : "");
    if (!show) loadHistory();
  }
  function exportFile() {
    const transcript=(c:Call | LiveCallView)=>c.transcript.map(line=>`${line.speaker}: ${line.text}`).join("\n");
    const rows=[
      ...filtered.map(c=>({date:c.createdAt,cells:[c.name,c.phone,c.agentName,c.direction,c.language,outcomeLabel[c.outcome],c.createdAt,c.duration,c.leadSource || c.source,"Simulated",c.summary,"",transcript(c),"","",""]})),
      ...visibleLive.map(c=>({date:c.createdAt,cells:[c.name,c.phone,c.agentName,"outbound",c.language,liveStatusLabel[c.status],c.createdAt,c.duration,c.campaignName || "Live test","Live",c.summary || "",c.callerId || "",transcript(c),c.review?.summary || "",c.review?.nextStep || "",c.review?.outcome || ""]})),
    ].sort((a,b)=>b.date.localeCompare(a.date));
    downloadCsv("callwins-conversations.csv",[["Contact","Phone","Agent","Direction","Language","Outcome or status","Date","Seconds","Source","Mode","Summary","Caller ID","Transcript","AI call notes","Next step","Caller response"],...rows.map(row=>row.cells)]);
  }
  return <><Heading title="Conversations" detail="Review call status, read transcripts, and export results."><Button secondary disabled={!hasResults} onClick={exportFile}><Download size={16}/>Export CSV</Button></Heading>
    <div className="bd-box">
      <div className="bd-tools" role="group" aria-label="Conversation history">
        <button type="button" aria-pressed={!practice} className={`bd-btn ${practice ? "bd-secondary" : "bd-primary"}`} onClick={()=>showPractice(false)}>Live calls</button>
        <button type="button" aria-pressed={practice} className={`bd-btn ${practice ? "bd-primary" : "bd-secondary"}`} onClick={()=>showPractice(true)}>Practice calls</button>
      </div>
      <div className="bd-tools"><SearchBox value={search} onChange={setSearch} placeholder="Search conversations"/><select aria-label={practice ? "Filter by outcome" : "Filter by status"} value={outcome} onChange={e => setOutcome(e.target.value)}><option value="">All results</option>{practice ? outcomes.map(o => <option key={o} value={o}>{outcomeLabel[o]}</option>) : Object.entries(liveStatusLabel).map(([value,label])=><option key={value} value={`live:${value}`}>{label}</option>)}</select>
    {practice && <select aria-label="Filter by direction" value={direction} onChange={e => setDirection(e.target.value as Direction | "")}><option value="">All directions</option><option value="inbound">Inbound</option><option value="outbound">Outbound</option></select>}
    {practice && data.campaigns.length > 0 && <select aria-label="Filter by campaign" value={activeCampaign} onChange={e => setConversationParam("campaign",e.target.value)}><option value="">All campaigns</option>{data.campaigns.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}
    {!practice && (liveCampaign || liveCalls.some(c=>c.campaignId)) && <select aria-label="Filter by live campaign" value={liveCampaign} onChange={e=>setConversationParam("liveCampaign",e.target.value)}>
      <option value="">All live campaigns</option>{[...new Map(liveCalls.filter(c=>c.campaignId).map(c=>[c.campaignId,c.campaignName]))].map(([id,name])=><option key={id} value={id}>{name}</option>)}
    </select>}
    {filteredView && <button type="button" className="bd-textlink" onClick={clearFilters}>Clear filters</button>}</div></div>
    {!practice && historyLoading && <p className="bd-form-note" role="status">Loading live calls…</p>}
    {!practice && historyError && <div className="bd-alert" role="alert">{historyError} <button type="button" className="bd-textlink" onClick={loadHistory}>Retry loading live calls</button></div>}
    {!practice && <LiveHistory enabled={liveEnabled} calls={liveCalls} visibleCalls={visibleLive} setCalls={setLiveCalls} detail={liveDetail} selectDetail={id=>setConversationParam("live",id)}/>}
    {filtered.length>0 && <><h2 className="bd-simulation-heading">Simulated conversations</h2><div className="bd-box bd-table-scroll"><table className="bd-table"><thead><tr><th>Contact</th><th>Agent</th><th>Outcome</th><th>Duration</th><th>Time</th><th><span className="bd-sr">Details</span></th></tr></thead><tbody>{filtered.map(c => <tr key={c.id}><td><button className="bd-record" onClick={() => setDetail(c.id)}><span className="bd-avatar">{c.direction === "inbound" ? <ArrowDownLeft size={16}/> : <ArrowUpRight size={16}/>}</span><span><b>{c.name}</b><small>{c.phone}</small></span></button></td><td>{c.agentName}</td><td><span className={"bd-pill "+c.outcome}>{outcomeLabel[c.outcome]}</span></td><td>{duration(c.duration)}</td><td>{timeStamp(c.createdAt)}</td><td><button className="bd-icon" aria-label={"View conversation with " + c.name} onClick={() => setDetail(c.id)}><ChevronRight size={16}/></button></td></tr>)}</tbody></table></div></>}
    {!hasResults && (practice || (!historyLoading && !historyError)) && <div className="bd-box"><Empty
      title={hasHistory ? "No matching conversations" : practice ? "No practice calls yet" : "No live calls yet"}
      detail={hasHistory ? "Change a filter or search for another contact." : practice ? "Choose a voice agent to run a practice call." : "Real outbound calls will appear here once your calling line is connected."}
      action={hasHistory && filteredView ? <Button secondary onClick={clearFilters}>Clear filters</Button> : !hasHistory && <InlineLink href={practice || liveEnabled ? "/workspace/agents" : "/workspace/connections#phone-numbers"}>{practice || liveEnabled ? "Open voice agents" : "Open call setup"}</InlineLink>}/></div>}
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
    <h4>Summary</h4><p>{c.summary}</p>{c.property && (c.outcome==="interested" || c.outcome==="callback") && <InlineLink href="/workspace/follow-ups?mode=practice">Open follow-ups</InlineLink>}{c.brief && <details className="bd-hook"><summary>Agent brief used</summary><p>{c.brief}</p></details>}<h4>Transcript</h4>{c.transcript.length ? <><button className="bd-textlink" onClick={speak}>{playing ? <Square size={14}/> : <Volume2 size={14}/>} {playing ? "Stop reading" : "Read aloud with device voice"}</button>{audioError && <p role="status" className="bd-form-note">{audioError}</p>}<ol className="bd-transcript">{c.transcript.map((line,i) => <li key={i}><b>{line.speaker}</b><p>{line.text}</p></li>)}</ol></> : <p className="bd-muted">This call has no spoken exchange.</p>}
    {!!c.actions?.length && <><h4>Simulated actions</h4><ul className="bd-receipts">{c.actions.map((action,i) => <li key={i}><b>{action.type}</b> · {action.detail}</li>)}</ul></>}
    {c.previousCallId && <button className="bd-textlink" onClick={() => previous(c.previousCallId!)}>View previous conversation</button>}
    {c.webhook && <details className="bd-hook"><summary>Signed webhook preview</summary><p>Generated locally for this simulated event. Delivery is disabled.</p><small>Signature</small><pre>{c.webhook.signature}</pre><small>Payload</small><pre>{c.webhook.payload}</pre></details>}</div>;
}
