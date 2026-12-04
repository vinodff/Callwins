"use client";
import { useState } from "react";
import { AudioLines, Phone, Plus, Minus } from "lucide-react";

export function PricingCalculator() {
  const [calls, setCalls] = useState("2000");
  const [minutes, setMinutes] = useState("1.5");
  const [channels, setChannels] = useState(1);
  const [premium, setPremium] = useState(false);
  const rate = premium ? 6.8 : 5;
  const valid = calls !== "" && minutes !== "" && Number.isInteger(+calls) && +calls >= 0 && +calls <= 1000000 && +minutes > 0 && +minutes <= 120;
  const talk = +calls * +minutes * rate;
  const number = channels * 649;
  const rupees = (n: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n);
  return <section className="mk-calculator" aria-label="Monthly cost calculator">
    <div className="mk-form"><h2>Estimate your month</h2>
      <div className="mk-fields"><label>Connected calls per month<input type="number" min="0" max="1000000" step="1" value={calls} onChange={e=>setCalls(e.target.value)} /></label>
      <label>Average minutes per call<input type="number" min=".1" max="120" step=".1" value={minutes} onChange={e=>setMinutes(e.target.value)} /></label></div>
      <fieldset><legend>Voice tier</legend><div className="mk-toggle">{["Standard", "Premium"].map((name,i)=><button type="button" key={name} aria-pressed={premium === Boolean(i)} onClick={()=>setPremium(Boolean(i))}>{name} · ₹{i ? "6.80" : "5"}/min</button>)}</div></fieldset>
      <div className="mk-channel"><span><strong>Concurrent channels</strong><small>Each channel handles one call at a time.</small></span><div><button aria-label="Remove channel" disabled={channels === 1} onClick={()=>setChannels(channels-1)}><Minus size={16}/></button><output aria-label="Channels">{channels}</output><button aria-label="Add channel" disabled={channels === 50} onClick={()=>setChannels(channels+1)}><Plus size={16}/></button></div></div>
    </div><div className="mk-estimate" aria-live="polite"><span>Monthly estimate</span><strong>{valid ? rupees(talk + number) : "—"}</strong><small>{valid ? "Before GST · illustrative rates" : "Enter valid call volume and duration."}</small>
    <dl><div><dt><AudioLines size={16}/> Connected time</dt><dd>{valid ? rupees(talk) : "—"}</dd></div><div><dt><Phone size={16}/> Number & channels</dt><dd>{rupees(number)}</dd></div></dl></div>
  </section>;
}
