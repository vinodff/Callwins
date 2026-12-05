"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Building2, CalendarDays, ChevronDown, ClipboardCheck, Globe2, Mic, RotateCw, Square } from "lucide-react";
import { saveAgentDraft } from "../workspace/agentDraft";

export const languages = [
  ["Hindi","hi-IN","हिन्दी"],["Telugu","te-IN","తెలుగు"],["Tamil","ta-IN","தமிழ்"],["Kannada","kn-IN","ಕನ್ನಡ"],["Malayalam","ml-IN","മലയാളം"],["Marathi","mr-IN","मराठी"],["English","en-IN","English"],
] as const;
const ideas = [
  { label: "Property leads", icon: Building2, text: "Call people who enquired about a flat. Ask their budget and arrange a convenient time for a site visit." },
  { label: "Appointment reminders", icon: CalendarDays, text: "Remind our customers about tomorrow’s appointments. Confirm the time or note when they would like to reschedule." },
  { label: "Renewal calls", icon: RotateCw, text: "Contact customers whose annual plan is due for renewal and record who wants a callback from our team." },
  { label: "Order confirmation", icon: ClipboardCheck, text: "Call customers to confirm their order and delivery address before we dispatch the package." },
];
interface Dictation {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: {error: string}) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type DictationWindow = Window & { SpeechRecognition?: new () => Dictation; webkitSpeechRecognition?: new () => Dictation };

export function BriefBuilder() {
  const [brief, setBrief] = useState("");
  const [language, setLanguage] = useState<string>("Hindi");
  const [notice, setNotice] = useState("");
  const [recording, setRecording] = useState(false);
  const active = useRef<Dictation | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const router = useRouter();
  useEffect(() => () => { if (active.current) { active.current.onend = null; active.current.onerror = null; active.current.onresult = null; active.current.abort(); } }, []);
  function dictate() {
    if (active.current) { active.current.stop(); return; }
    const browser = window as DictationWindow;
    const Engine = browser.SpeechRecognition || browser.webkitSpeechRecognition;
    if (!Engine) {setNotice("Voice input is unavailable in this browser. Type a brief or choose an example."); input.current?.focus(); return;}
    const recognizer = new Engine();
    recognizer.lang = languages.find(([label]) => label === language)?.[1] ?? "hi-IN";
    recognizer.continuous = false;
    recognizer.interimResults = false;
    recognizer.onresult = event => {
      const words = Array.from(event.results, result => result[0]?.transcript ?? "").join(" ").trim();
      if (words) setBrief(previous => [previous,words].filter(Boolean).join(" ").slice(0,2000));
    };
    recognizer.onerror = error => setNotice(error.error === "not-allowed" ? "Microphone permission was declined. You can still type your brief." : "Voice input could not hear you. Try again or type your brief.");
    recognizer.onend = () => {active.current = null; setRecording(false);};
    try { active.current = recognizer; recognizer.start(); setRecording(true); setNotice(""); }
    catch { active.current = null; setRecording(false); setNotice("Microphone unavailable. You can type your brief."); }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (brief.trim().length < 5) { setNotice("Describe the call in at least five characters, or choose an example below."); input.current?.focus(); return; }
    active.current?.stop();
    if (!saveAgentDraft({brief:brief.trim(),language})) {
      setNotice("Your browser could not save this draft. Copy your brief, then use Start free to open a workspace.");
      input.current?.focus();
      return;
    }
    router.push("/signup?draft=1");
  }
  return <form className="tp-builder" id="builder" onSubmit={submit}>
    <div className="tp-builder-head"><label htmlFor="call-brief">What should your voice agent do?</label>
      <label className="tp-language"><Globe2 size={16}/><select aria-label="Agent language" value={language} disabled={recording} onChange={event => setLanguage(event.target.value)}>{languages.map(([name]) => <option key={name}>{name}</option>)}</select><ChevronDown size={13}/></label>
    </div>
    <textarea ref={input} id="call-brief" name="brief" maxLength={2000} value={brief} onChange={event => {setBrief(event.target.value); setNotice("");}} placeholder="For example, call new property leads, ask what they’re looking for, and book a site visit."/>
    <div className="tp-suggestions"><span>Try</span>{ideas.map(({label,icon:Icon,text}) => <button type="button" key={label} onClick={() => {setBrief(text); setNotice(""); input.current?.focus();}}><Icon size={13}/>{label}</button>)}</div>
    {notice && <p className="tp-builder-status" role="status">{notice}</p>}
    <div className="tp-builder-actions"><button aria-pressed={recording} type="button" className="tp-mic" onClick={dictate}><span>{recording ? <Square size={15} /> : <Mic size={17}/>}</span>{recording ? "Stop recording" : "Dictate brief"}</button>
      <button type="submit" className="bd-btn bd-btn-light">Build my agent <ArrowRight size={17}/></button></div>
  </form>;
}
