"use client";
import { useEffect, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AudioLines, Building2, Globe2, Pencil, Phone, Plus, Sparkles, Trash2 } from "lucide-react";
import { languages, outcomes, type Agent, type Direction, type Language, type Outcome, type PropertyFollowUp, type PropertyProject } from "../../lib/types";
import { Button, Empty, Heading, InlineLink, Modal, outcomeLabel, type PanelProps } from "./ui";
import { LiveDial, type LiveAccess } from "./LiveCalls";
import { takeAgentDraft } from "./agentDraft";
import { ProductAnswers } from "./ProductAnswers";
import { KnowledgePanel } from "./KnowledgePanel";
import { HandoffPanel } from "./HandoffPanel";
import type { ProductFacts } from "../../lib/product-facts";
import styles from "./PropertyWorkspace.module.css";

const voices = ["Mira", "Arun", "Tara", "Kabir"];
const greetings: Record<Language,string> = {English:"Hello! Is this a good time to speak?",Hindi:"नमस्ते जी! क्या अभी आपसे बात कर सकते हैं?",Tamil:"வணக்கம்! இப்போது பேசலாமா?",Telugu:"నమస్కారం అండి! ఇప్పుడు మాట్లాడవచ్చా?",Kannada:"ನಮಸ್ಕಾರ! ಈಗ ಮಾತನಾಡಬಹುದೇ?",Malayalam:"നമസ്കാരം! ഇപ്പോൾ സംസാരിക്കാമോ?",Marathi:"नमस्कार! आत्ता बोलायला वेळ आहे का?"};
type Draft = Omit<Agent,"id"|"createdAt"|"property"|"product"|"useShopFacts"> & {id?:string;property?: PropertyProject | null; useShopFacts?:boolean; product?:ProductFacts|null};
const blank: Draft = { name: "", language: "Hindi", voice: "Mira", brief: "" };
const blankProject:PropertyProject = {name:"",location:"",priceGuide:"",details:"",visitNotes:""};
const propertyPreset:Draft = {
  ...blank,
  name:"Property enquiry agent",
  language:"Telugu",
  brief:"Introduce yourself once as the property team’s AI assistant and check if the buyer has a minute. Use everyday words in the buyer’s language. Answer what they asked using the saved project details. If knowing their budget, area or timeline would help, ask about one at a time. If they want to see a flat, ask when a visit would suit them. Repeat a requested callback time. Let the team confirm prices and appointments. If the buyer says no, thank them and close.",
  property:blankProject,
};

export function Agents({ data, mutate, busy,live,onNumbersChange }: PanelProps & {live:LiveAccess;onNumbersChange:(numbers:string[])=>void}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [test, setTest] = useState<Agent | null>(null);
  const [carrierRequest,setCarrierRequest]=useState<{agent:Agent;contact?:PropertyFollowUp}|null>(null);
  const [remove, setRemove] = useState<Agent | null>(null);
  const [enhance,setEnhance] = useState(false);
  const [draftNotice,setDraftNotice]=useState("");
  const router = useRouter();
  const searchParams=useSearchParams();
  const urlAction=searchParams.toString();
  const followUpId=searchParams.get("followup");
  const enquiry=data.propertyFollowUps?.find(row=>row.id===followUpId && row.source!=="practice" && row.status!=="closed" && !row.details?.optOut &&
    !data.contacts.some(contact=>contact.phone===row.phone && contact.dnd));
  const enquiryAgent=enquiry && data.agents.find(agent=>agent.id===enquiry.agentId && agent.property?.name===enquiry.projectName && agent.property.location===enquiry.projectLocation);
  useEffect(() => {
    const url=new URL(window.location.href);
    const params=url.searchParams;
    const fromDraft=params.get("draft")==="1";
    const requestedAgent=params.get("test");
    if (params.get("property")==="1") {
      setDraft(propertyPreset);
      setDraftNotice("");
      setEnhance(false);
    } else if (fromDraft || params.has("new") || params.has("brief")) {
      const stored=fromDraft ? takeAgentDraft(data.profile.email) : null;
      const language=stored?.language || languages.find(value=>value.toLowerCase()===params.get("language")?.toLowerCase()) || blank.language;
      setDraft({...blank,brief:(stored?.brief || params.get("brief") || "").slice(0,4000),language,voice:(stored?.voice || params.get("voice") || blank.voice).slice(0,80)});
      setDraftNotice(fromDraft && !stored ? "Your draft could not be loaded. You can write new instructions below." : "");
      setEnhance(false);
    } else if (requestedAgent) {
      const agent=data.agents.find(agent=>agent.id===requestedAgent);
      if (agent) setTest(agent);
    } else return;
    for (const key of ["property","new","draft","brief","language","voice","test"]) params.delete(key);
    window.history.replaceState(null,"",url);
  }, [urlAction,data.agents,data.profile.email]);
  function openDraft(next:Draft) {
    setDraftNotice("");
    setEnhance(false);
    setDraft(next);
  }
  async function save(event: FormEvent) {
    event.preventDefault(); if (!draft) return;
    if (await mutate({ type: "agent.save", ...draft }, draft.id ? "Agent updated." : "Voice agent created.")) setDraft(null);
  }
  function changeProject(key:keyof PropertyProject,value:string) {
    setDraft(previous=>previous?.property ? {...previous,property:{...previous.property,[key]:value}} : previous);
  }
  async function run(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!test) return;
    const form = new FormData(event.currentTarget);
    const ok = await mutate({type: "call.test", agentId: test.id, name: String(form.get("name")), phone: String(form.get("phone")), direction: form.get("direction") as Direction, scenario: form.get("scenario") as Outcome}, "Simulated conversation saved.");
    if (ok) { setTest(null); router.push("/workspace/calls?mode=practice"); }
  }
  return <>
    <Heading title="Voice agents" detail="Give your agent one job, choose a language, and try a practice call.">
      <div className={styles.agentActions}>
        <Button secondary onClick={() => openDraft(propertyPreset)}><Building2 size={16} aria-hidden="true"/>Property agent</Button>
        <Button onClick={() => openDraft({...blank})}><Plus size={16} aria-hidden="true"/>New agent</Button>
      </div>
    </Heading>
    {enquiry && enquiryAgent && <section className="bd-box bd-padded" aria-label="Selected property enquiry">
      <h2>{enquiry.contactName}</h2><p className="bd-form-note">{enquiry.projectName} · {enquiry.phone}</p>
      {live.canManageRecipients ? <Button secondary onClick={()=>setCarrierRequest({agent:enquiryAgent,contact:enquiry})}>Prepare approved test call</Button> :
        <p className="bd-form-note">This enquiry is saved in Follow-ups. Live tests require an approved account.</p>}
    </section>}
    {!data.agents.length ? <Empty title="Create your first voice agent" detail="Describe what the agent should ask and what information it should collect."/> :
      <div className="bd-cards">{data.agents.map((agent, i) => <article key={agent.id} className="bd-agent-card">
        <div className={"bd-agent-banner shade-" + (i % 3)} aria-hidden><div className="bd-wave">{Array.from({length: 44}, (_, j) => <i key={j} style={{height: Math.round(9 + Math.abs(Math.cos((i+j)*.43)*Math.sin(j*.24))*54) + "px"}}/>)}</div><span className="bd-agent-glyph"><AudioLines size={21}/></span></div>
        <div className="bd-agent-info"><h2>{agent.name}</h2><div className="bd-meta"><Globe2 size={14}/>{agent.language}<span>·</span>{agent.voice}</div><p>{agent.brief}</p>
          {agent.property && <div className={styles.agentProject}><span><Building2 size={14} aria-hidden="true"/>{agent.property.name}</span><InlineLink href="/workspace/follow-ups">Open follow-ups</InlineLink></div>}
          {agent.useShopFacts && <div className={styles.agentProject}><span>{data.shop?.name || "Shop facts"}</span><InlineLink href="/workspace/shop">View shop facts</InlineLink></div>}
          {agent.product && <div className={styles.agentProject}><span>{agent.product.name} · {Object.keys(agent.product.answers).length} product answers</span></div>}
          {agent.product && <KnowledgePanel agent={agent}/>}
          {live.canManageRecipients && <HandoffPanel agentId={agent.id}/>}
          <div className="bd-card-actions"><Button secondary onClick={() => setTest(agent)}><Phone size={14}/>Practice call</Button><button className="bd-icon" onClick={() => openDraft({...agent})} aria-label={"Edit " + agent.name} title="Edit agent"><Pencil size={16}/></button><button className="bd-icon" onClick={() => setRemove(agent)} aria-label={"Delete " + agent.name} title="Delete agent"><Trash2 size={16}/></button></div>
          {(live.enabled || live.canManageRecipients) && <button className="bd-textlink bd-live-action" onClick={()=>setCarrierRequest({agent})}>Place live test call</button>}
        </div></article>)}</div>}
    {draft && <Modal title={draft.id ? "Edit voice agent" : "New voice agent"} close={() => {if (!busy) setDraft(null);}}>{draftNotice && <p className="bd-form-note" role="status">{draftNotice}</p>}<form className="bd-form" onSubmit={save}>
      <label>Agent name<input required autoFocus value={draft.name} maxLength={80} onChange={e => setDraft({...draft, name:e.target.value})} placeholder="e.g. Mira from Acme"/></label>
      <div className="bd-grid2"><label>Language<select value={draft.language} onChange={e => setDraft({...draft, language:e.target.value as Language})}>{languages.map(l => <option key={l}>{l}</option>)}</select></label>
      <label>Voice<select value={draft.voice} onChange={e => setDraft({...draft, voice:e.target.value})}>{[...new Set([...voices, draft.voice])].map(voice => <option key={voice}>{voice}</option>)}</select></label></div>
      <label>Call brief<textarea required rows={5} minLength={5} maxLength={4000} aria-describedby="agent-brief-hint" value={draft.brief} onChange={e => setDraft({...draft, brief:e.target.value})} placeholder="Introduce our studio, confirm the enquiry and arrange a visit."/></label>
      <p className="bd-form-note" id="agent-brief-hint">Write in plain language. Say why the agent is calling, what it should ask, and what it should do next.</p>
      <label className="bd-live-confirm"><input type="checkbox" checked={!!draft.roomTone} onChange={e=>setDraft({...draft,roomTone:e.target.checked})}/>Add quiet room tone to live calls</label>
      {draft.roomTone && <fieldset className={styles.projectFields}>
        <legend>Office ambience</legend>
        <label>Background volume<select value={draft.roomTone===true ? "balanced" : draft.roomTone}
          onChange={e=>setDraft({...draft,roomTone:e.target.value==="soft" ? "soft" : e.target.value==="clear" ? "clear" : true})}>
          <option value="soft">Soft</option><option value="balanced">Balanced</option><option value="clear">More audible</option>
        </select></label>
        <audio controls loop preload="none" aria-label="Preview office ambience" src="/samples/office.wav" style={{width:"100%",minWidth:0}}
          ref={player=>{if (player) player.volume=draft.roomTone==="clear" ? 0.36 : draft.roomTone==="soft" ? 0.1 : 0.21;}}/>
        <p className="bd-form-note">The sound continues between turns and gets quieter when the agent speaks. Phone speakers may sound different.</p>
      </fieldset>}
      <label className="bd-live-confirm"><input type="checkbox" checked={!!draft.product} onChange={e=>setDraft({...draft,product:e.target.checked ? {name:"",language:draft.language,answers:{}} : null,useShopFacts:false,property:null})}/>Use product answers on live calls</label>
      {draft.product && <ProductAnswers key={draft.language+"-"+draft.product.language} startingLanguage={draft.language} value={draft.product} change={product=>setDraft({...draft,product})}/>}
      {!!data.shop && <label className="bd-live-confirm"><input type="checkbox" checked={!!draft.useShopFacts} aria-describedby="agent-shop-facts" onChange={e=>setDraft({...draft,useShopFacts:e.target.checked,property:e.target.checked ? null : draft.property,product:e.target.checked ? null : draft.product})}/>Use my shop facts on live calls</label>}
      <p className="bd-form-note" id="agent-shop-facts">{data.shop ? "The agent answers from your saved hours, address, services and prices. Your team can confirm details you leave blank." : <InlineLink href="/workspace/shop">Add approved business facts in My shop</InlineLink>}</p>
      <label className="bd-live-confirm"><input type="checkbox" checked={!!draft.property} onChange={e=>setDraft({...draft,property:e.target.checked ? {...blankProject} : null,useShopFacts:e.target.checked ? false : draft.useShopFacts,product:e.target.checked ? null : draft.product})}/>Use property project facts</label>
      {draft.property && <fieldset className={styles.projectFields}>
        <legend>Property project</legend>
        <p className="bd-form-note">Enter the facts your team approves for callers. Leave unconfirmed details blank so the agent can ask your team to check them.</p>
        <label>Project name<input required maxLength={100} value={draft.property.name} onChange={e=>changeProject("name",e.target.value)} placeholder="e.g. Sunrise Residency"/></label>
        <label>Project location<input required maxLength={160} value={draft.property.location} onChange={e=>changeProject("location",e.target.value)} placeholder="e.g. Nallagandla, Hyderabad"/></label>
        <label>Approved price guide<input maxLength={240} value={draft.property.priceGuide} onChange={e=>changeProject("priceGuide",e.target.value)} placeholder="e.g. Ask our team for the latest price"/></label>
        <label>Approved project facts<textarea rows={3} maxLength={1500} value={draft.property.details} onChange={e=>changeProject("details",e.target.value)} placeholder="e.g. Home sizes, availability and common questions"/></label>
        <label>Visit notes<textarea rows={2} maxLength={350} value={draft.property.visitNotes} onChange={e=>changeProject("visitNotes",e.target.value)} placeholder="e.g. Meet the team at the sales office"/></label>
      </fieldset>}
      <div><button type="button" className="bd-textlink" aria-expanded={enhance} onClick={() => setEnhance(!enhance)}><Sparkles size={15}/>Enhance opening</button></div>
      {enhance && <div className="bd-enhance"><p><b>{draft.language} greeting</b></p><p>{greetings[draft.language]}</p><button type="button" className="bd-textlink" disabled={draft.brief.includes(greetings[draft.language]) || draft.brief.length + greetings[draft.language].length + 2 > 4000} onClick={() => {setDraft({...draft,brief:(greetings[draft.language] + "\n\n" + draft.brief).trim()});setEnhance(false);}}>Use greeting</button></div>}
      <div className="bd-actions"><Button secondary disabled={busy} onClick={() => setDraft(null)}>Cancel</Button><Button type="submit" busy={busy}>{draft.id ? "Save changes" : "Create agent"}</Button></div>
    </form></Modal>}
    {test && <Modal title="Practice call" close={() => {if (!busy) setTest(null);}}><p className="bd-form-note">Try {test.name} without dialing a phone. Use the sample details below or change them before running the simulation.</p>
      <form onSubmit={run} className="bd-form"><label>Contact name<input name="name" defaultValue="Sample customer" maxLength={80} required/></label><label>Phone number<input name="phone" type="tel" defaultValue="+12025550101" required maxLength={25}/></label>
        <div className="bd-grid2"><label>Call direction<select name="direction"><option value="outbound">Outbound</option><option value="inbound">Inbound</option></select></label>
        <label>Test outcome<select name="scenario">{outcomes.map(o => <option key={o} value={o}>{outcomeLabel[o]}</option>)}</select></label></div>
        <div className="bd-actions"><Button secondary disabled={busy} onClick={() => setTest(null)}>Cancel</Button><Button type="submit" busy={busy}>Run simulation</Button></div>
      </form></Modal>}
    {carrierRequest && <LiveDial agent={carrierRequest.agent} initialContact={carrierRequest.contact ? {name:carrierRequest.contact.contactName,phone:carrierRequest.contact.phone} : undefined}
      live={live} onNumbersChange={onNumbersChange} close={()=>setCarrierRequest(null)} onQueued={id=>{setCarrierRequest(null);router.push("/workspace/calls?live="+encodeURIComponent(id));}}/>}
    {remove && <Modal title="Delete voice agent?" close={() => setRemove(null)}><p className="bd-form-note">Remove {remove.name} from this workspace? Its past conversations will remain in your history.</p>
      <div className="bd-actions"><Button secondary onClick={() => setRemove(null)}>Cancel</Button><Button busy={busy} onClick={async () => { if (await mutate({type:"agent.delete", id:remove.id}, "Agent deleted.")) setRemove(null); }}>Delete agent</Button></div></Modal>}
  </>;
}
