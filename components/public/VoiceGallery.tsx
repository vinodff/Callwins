"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, AudioLines, ChevronDown, Globe2, LoaderCircle, Pause, Play } from "lucide-react";
import { languages } from "./BriefBuilder";
import samples from "./samples.json";
import { useAudioPreview } from "./useAudioPreview";

export function SoundBars({ seed = 1 }: { seed?: number }) {
  return <span className="tp-soundbars" aria-hidden="true">{Array.from({length: 43}, (_, i) => (
    <i key={i} style={{height: Math.round(12 + Math.abs(Math.cos(i*.73+seed)*Math.sin(i*.28+seed))*84) + "%"}}/>
  ))}</span>;
}

type Language = keyof typeof samples[number]["lines"];
export function VoiceGallery({ full = false }: { full?: boolean }) {
  const [language, setLanguage] = useState<Language>("Hindi");
  const preview = useAudioPreview();
  const { playing, loading, stop, error } = preview;
  const locale = languages.find(([name]) => name === language)![1];
  return <section className="tp-gallery tp-section bd-container" id="voices">
    <div className="tp-section-heading"><div className="tp-heading-copy"><p className="tp-kicker"><AudioLines size={16}/> Voice library</p><h2>Hear the <em>conversation.</em></h2><p>Listen to sample lines for everyday business calls. Your live agent uses the voice set for its language.</p></div>
      <label className="tp-picker"><Globe2 size={16}/><select aria-label="Voice sample language" value={language} onChange={e => {stop(); setLanguage(e.target.value as Language);}}>{languages.map(([label]) => <option key={label}>{label}</option>)}</select><ChevronDown size={13}/></label></div>
    <div className="tp-voice-grid">{(full ? samples : samples.slice(0,3)).map((sample, i) =>
      <article className={'tp-voice-card tp-tone-' + i % 3} key={sample.id}><div className="tp-voice-body"><span className="tp-voice-type">{sample.industry}</span><h3>{sample.title}</h3><p>{sample.detail}</p>
        <div className={'tp-audio' + (playing===sample.id ? ' is-playing' : '')}><button type="button" aria-label={(playing===sample.id || loading===sample.id ? "Stop " : "Play ") + sample.title + " in " + language} aria-pressed={playing===sample.id} onClick={() => void preview.play(sample.id,locale)}>{loading===sample.id ? <LoaderCircle size={18}/> : playing===sample.id ? <Pause size={17} fill="currentColor"/> : <Play size={16} fill="currentColor"/>}</button><SoundBars seed={i+1}/></div>
        <details><summary>Transcript <ChevronDown size={14}/></summary><p lang={languages.find(([name]) => name===language)?.[1]}>{sample.lines[language]}</p></details>
      </div></article>)}</div>
    {error && <p role="status">{error}</p>}
    {!full && <Link className="tp-text-link" href="/voices">Browse all voice samples <ArrowRight size={16}/></Link>}
  </section>;
}
