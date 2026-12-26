"use client";
import { useState } from "react";
import { productTopics, topicKeys, type ProductFacts, type ProductTopic } from "../../lib/product-facts";
import { languages, type Language } from "../../lib/types";
import { directProductReply, productClosing, productOpening } from "../../lib-live/product-dialogue";
import { refusalGoodbye } from "../../lib-live/conversation-style";
import { languageTurn } from "../../lib-live/conversation-controls";
import type { ChatTurn } from "../../lib-live/speech";
import styles from "./PropertyWorkspace.module.css";

export function ProductAnswers({value,change,startingLanguage}:{value:ProductFacts;change:(product:ProductFacts)=>void;startingLanguage:Language}) {
  const [topic,setTopic]=useState<ProductTopic>("website");
  const [question,setQuestion]=useState("");
  const [history,setHistory]=useState<ChatTurn[]>([]);
  const [needsModel,setNeedsModel]=useState(false);
  const [ended,setEnded]=useState(false);
  const [previewLanguage,setPreviewLanguage]=useState(startingLanguage);
  const count=topicKeys.filter(key=>value.answers[key]?.trim()).length;
  function update(key:ProductTopic,answer:string) {
    change({...value,answers:{...value.answers,[key]:answer}});
  }
  function preview() {
    if (ended || !question.trim()) return;
    const turns:ChatTurn[]=[...history.slice(-18),{role:"user",content:question.trim()}];
    const opening:ChatTurn={role:"assistant",content:productOpening(startingLanguage,value)};
    const active=previewLanguage;
    const turn=languageTurn(active,question);
    const closing=refusalGoodbye(active,question) || productClosing(active,turn.question,history.at(-1)?.content ?? opening.content);
    const reply=closing || turn.ack || directProductReply(active,value,[opening,...turns]);
    setPreviewLanguage(turn.language);
    setEnded(!!closing);
    setNeedsModel(!reply);
    setHistory(reply ? [...turns,{role:"assistant",content:reply}] : turns);
    setQuestion("");
  }
  return <fieldset className={styles.projectFields}>
    <legend>Product answers · {count} filled in</legend>
    <p className="bd-form-note">Write short answers as you want them spoken. Use verified details, spell out web addresses for listeners and leave unknown topics blank.</p>
    <label>Product name<input required maxLength={80} value={value.name} onChange={e=>change({...value,name:e.target.value})}/></label>
    <label>Answer language<select value={value.language} onChange={e=>change({...value,language:e.target.value as Language})}>{languages.map(l=><option key={l}>{l}</option>)}</select></label>
    {["Telugu","English","Hindi"].includes(value.language) && <>
      <label>Spoken assistant name (optional)<input maxLength={48} value={value.spokenName ?? ""} onChange={e=>change({...value,spokenName:e.target.value})}/></label>
      <p className="bd-form-note">Use the name callers should hear, spelled as you want it pronounced. Leave blank to identify the AI by product only.</p>
      <label>Reason for calling (optional)<input maxLength={120} value={value.callReason ?? ""} onChange={e=>change({...value,callReason:e.target.value})}/></label>
      <p className="bd-form-note">Write one short sentence in {value.language}. The agent adds its AI introduction and asks if now is a good time.</p>
      {value.name.trim() && <p className="bd-form-note"><b>Opening</b> · {productOpening(startingLanguage,value)}</p>}
    </>}
    <label>What the product does<textarea required maxLength={360} rows={3} value={value.answers.overview ?? ""} onChange={e=>update("overview",e.target.value)}/></label>
    <label>Answer topic<select value={topic} onChange={e=>setTopic(e.target.value as ProductTopic)}>
      {topicKeys.filter(key=>key!=="overview").map(key=><option key={key} value={key}>{productTopics[key]}{value.answers[key]?.trim() ? " ✓" : ""}</option>)}
    </select></label>
    <label>{productTopics[topic]}<textarea key={topic} rows={4} value={value.answers[topic] ?? ""} maxLength={360} onChange={e=>update(topic,e.target.value)}/></label>
    <p className="bd-form-note">Save your edits, then open Knowledge on this agent to review website changes. Approved prices override draft answers and pending prices are withheld on live calls.</p>
    <details>
      <summary>Try a question without calling</summary>
      <p className="bd-form-note">Preview instant answers in {previewLanguage}. This chat uses only the draft above. It skips synced sources, approvals, audio and AI requests.</p>
      <div aria-live="polite">
        {history.map((turn,index)=><p className="bd-form-note" key={index}><b>{turn.role==="user" ? "You" : "Agent"}</b> · {turn.content}</p>)}
        {needsModel && <p className="bd-form-note">{previewLanguage!==value.language ? "This preview cannot translate saved answers. Live calls can translate a matching answer." : "No instant match. On a live call the AI will check for a relevant saved answer."}</p>}
        {ended && <p className="bd-form-note">Call ended. Reset chat to try another conversation.</p>}
      </div>
      <label>Test question<input maxLength={400} disabled={ended} value={question} onChange={e=>setQuestion(e.target.value)}
        onKeyDown={e=>{if (e.key==="Enter" && !e.nativeEvent.isComposing) {e.preventDefault();preview();}}}/></label>
      <div className="bd-actions">
        <button type="button" className="bd-textlink" onClick={()=>{setHistory([]);setQuestion("");setNeedsModel(false);setEnded(false);setPreviewLanguage(startingLanguage);}}>Reset chat</button>
        <button type="button" className="bd-btn bd-secondary" disabled={ended || !question.trim() || !value.answers.overview?.trim()} onClick={preview}>Test answer</button>
      </div>
    </details>
  </fieldset>;
}
