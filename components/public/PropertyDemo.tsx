"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, ClipboardList, MapPin, MessageCircle } from "lucide-react";
import styles from "./PropertyDemo.module.css";

type Line = { speaker:"agent" | "buyer"; en:string; te:string };
type Scenario = {
  id:string;
  choice:string;
  outcome:string;
  tone:"success" | "attention" | "neutral";
  lines:Line[];
  facts:{ label:string; value:string }[];
  next:string;
};

const opening:Line = {
  speaker:"agent",
  en:"Hello, I’m the AI assistant for Cedar Terrace. You asked about a flat in Miyapur. Is now a good time to talk?",
  te:"హలో అండి! నేను సీడార్ టెర్రస్ ఏఐ అసిస్టెంట్‌ని. మియాపూర్‌లో ఫ్లాట్ గురించి అడిగారు కదా. ఇప్పుడు ఓ నిమిషం మాట్లాడొచ్చా?",
};

const scenarios:Scenario[] = [
  {
    id:"visit", choice:"Arrange a visit", outcome:"Site visit requested", tone:"success",
    lines:[opening,
      {speaker:"buyer",en:"Yes. We’re looking for a two-bedroom flat under ₹85 lakh. Can we visit on Sunday?",te:"ఆ, చెప్పండి. ఎనభై ఐదు లక్షల్లో రెండు బెడ్‌రూమ్‌ల ఫ్లాట్ చూస్తున్నాం. ఆదివారం వచ్చి చూడొచ్చా?"},
      {speaker:"agent",en:"I can pass along a request for Sunday. Would morning or afternoon suit you?",te:"ఆదివారం అన్నారుగా. పొద్దున రావడం వీలవుతుందా, మధ్యాహ్నమా?"},
      {speaker:"buyer",en:"Sunday morning, please.",te:"పొద్దున అయితే మాకు బాగుంటుంది."},
      {speaker:"agent",en:"I’ve noted Sunday morning. The sales team will check availability and confirm the time.",te:"సరే అండి, ఆదివారం పొద్దున. ఏ టైమ్ ఖాళీగా ఉందో టీమ్ చూసి చెప్తుంది."},
    ],
    facts:[{label:"Budget",value:"Up to ₹85 lakh"},{label:"Looking for",value:"2 bedrooms"},{label:"Visit preference",value:"Sunday morning"}],
    next:"Check the team’s available slots and confirm a time with the buyer.",
  },
  {
    id:"callback", choice:"Call back later", outcome:"Callback requested", tone:"attention",
    lines:[opening,
      {speaker:"buyer",en:"I’m in a meeting. Can you call tomorrow at 6 pm?",te:"ఇప్పుడు మీటింగ్‌లో ఉన్నాను. రేపు సాయంత్రం ఆరింటికి కాల్ చేస్తారా?"},
      {speaker:"agent",en:"Of course. I’ll note tomorrow at 6 pm for the sales team.",te:"సరే అండి. రేపు సాయంత్రం ఆరింటికి కాల్ చేయమన్నారని టీమ్‌కి చెప్తాను."},
    ],
    facts:[{label:"Requested time",value:"Tomorrow at 6 pm"},{label:"Topic",value:"Miyapur flat enquiry"}],
    next:"Assign the callback with the buyer’s requested time and original enquiry.",
  },
  {
    id:"price", choice:"Verify a price", outcome:"Price check needed", tone:"attention",
    lines:[opening,
      {speaker:"buyer",en:"Yes. What’s the exact price for a corner flat on the fifth floor?",te:"ఆ, ఐదో ఫ్లోర్‌లో కార్నర్ ఫ్లాట్ ఎంత పడుతుంది?"},
      {speaker:"agent",en:"I don’t have an approved price for that flat yet. May I ask the team to verify it and call you back?",te:"ఆ ఫ్లాట్ రేటు నా దగ్గర లేదండి. టీమ్‌ని అడిగి మీకు కాల్ చేయమంటారా?"},
      {speaker:"buyer",en:"Yes, please check that specific flat.",te:"ఆ, అదే ఫ్లాట్ రేటు అడిగి చెప్పండి."},
    ],
    facts:[{label:"Unit preference",value:"Fifth-floor corner flat"},{label:"Price status",value:"Needs verification"}],
    next:"Have a salesperson verify the unit and share the current quote.",
  },
  {
    id:"stop", choice:"Stop calling", outcome:"Opt-out requested", tone:"neutral",
    lines:[opening,
      {speaker:"buyer",en:"I’m no longer looking. Please stop calling this number.",te:"మేము ఇప్పుడు ఫ్లాట్ చూడటం లేదు. ఈ నంబర్‌కి మళ్లీ కాల్ చేయకండి."},
      {speaker:"agent",en:"Understood. I’ll record your request to stop calls. Thank you for letting us know.",te:"అర్థమైందండి. మళ్లీ కాల్ వద్దని నోట్ చేస్తాను. థాంక్స్."},
    ],
    facts:[{label:"Buyer preference",value:"No further calls"},{label:"Follow-up",value:"Blocked"}],
    next:"Record the opt-out and prevent any future follow-up calls to this number.",
  },
];

const signup = "/signup?next=%2Fworkspace%2Fagents%3Fproperty%3D1";

export function PropertyDemo() {
  const [selected,setSelected] = useState(scenarios[0].id);
  const [telugu,setTelugu] = useState(false);
  const current = scenarios.find(scenario=>scenario.id===selected) ?? scenarios[0];

  return <section aria-label="Property call preview">
    <fieldset className={styles.scenarios}>
      <legend>Choose a buyer scenario</legend>
      <div className={styles.choices}>
        {scenarios.map(scenario=><label key={scenario.id} className={styles.choice}>
          <input type="radio" name="property-scenario" value={scenario.id} checked={selected===scenario.id} onChange={()=>setSelected(scenario.id)}/>
          <span>{scenario.choice}</span>
        </label>)}
      </div>
    </fieldset>

    <div className={styles.preview}>
      <section className={styles.conversation} aria-labelledby="property-transcript">
        <header className={styles.conversationHeader}>
          <div>
            <p className={styles.project}><MapPin size={15} aria-hidden="true"/> Cedar Terrace · Miyapur</p>
            <h2 id="property-transcript">Sample conversation</h2>
          </div>
          <button type="button" className={styles.language} aria-pressed={telugu} onClick={()=>setTelugu(value=>!value)}>
            <span lang="te">తెలుగు</span><span>Telugu script</span>
          </button>
        </header>
        <ol className={styles.transcript} role="list">
          {current.lines.map((line,index)=><li key={`${current.id}-${index}`} className={line.speaker==="buyer" ? styles.buyer : styles.agent}>
            <span className={styles.speaker}>{line.speaker==="buyer" ? "Buyer" : "CallsWins agent"}</span>
            <p lang={telugu ? "te" : "en"}>{telugu ? line.te : line.en}</p>
          </li>)}
        </ol>
      </section>

      <section className={styles.result} aria-labelledby="property-outcome" aria-live="polite">
        <p className={styles.resultLabel}><ClipboardList size={17} aria-hidden="true"/> Example sales note</p>
        <h2 id="property-outcome" data-tone={current.tone}>{current.outcome}</h2>
        <dl className={styles.facts}>
          {current.facts.map(fact=><div key={fact.label}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>)}
        </dl>
        <div className={styles.next}>
          <MessageCircle size={18} aria-hidden="true"/>
          <div><h3>Next step</h3><p>{current.next}</p></div>
        </div>
      </section>
    </div>

    <div className={styles.invitation}>
      <p>Try the same workflow with your property details and a practice call.</p>
      <Link href={signup} className="bd-btn bd-btn-primary">Set up my property agent <ArrowRight size={16} aria-hidden="true"/></Link>
    </div>
  </section>;
}
