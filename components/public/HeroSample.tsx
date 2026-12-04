"use client";

import { AudioLines, Pause, Play } from "lucide-react";
import { SoundBars } from "./VoiceGallery";
import { useAudioPreview } from "./useAudioPreview";
import samples from "./samples.json";

export function HeroSample() {
  const sample = samples[0];
  const preview = useAudioPreview();
  return <aside className="tp-postcard" aria-label="Featured Hindi voice sample">
    <div className="tp-postcard-meta"><span><AudioLines size={15}/> Voice sample</span><span>हिन्दी / Hindi</span></div>
    <div className={'tp-postcard-wave' + (preview.playing ? ' tp-wave-active' : '')}><SoundBars seed={4}/></div>
    <div className="tp-postcard-controls"><div><strong>Property enquiry</strong><small>{preview.playing ? 'Playing · 0:' + String(Math.floor(preview.elapsed)).padStart(2,'0') : 'Outbound opening'}</small></div>
      <button type="button" aria-pressed={!!preview.playing} aria-label={preview.playing || preview.loading ? "Stop featured sample" : "Play featured sample"} onClick={() => void preview.play(sample.id,"hi-IN")}>{preview.playing ? <Pause size={16} fill="currentColor"/> : <Play size={16} fill="currentColor"/>}</button></div>
    <details><summary>Transcript</summary><p lang="hi">{sample.lines.Hindi}</p></details>
    {preview.error && <small role="status">{preview.error}</small>}
  </aside>;
}
