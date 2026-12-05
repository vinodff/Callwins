import { notFound } from "next/navigation";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Headphones } from "lucide-react";
import { SiteHeader, SiteFooter } from "@/components/public/SiteChrome";
import { VoiceGallery } from "@/components/public/VoiceGallery";
import { InquiryForm } from "@/components/market/InquiryForm";
import { PricingPage } from "@/components/market/PricingPage";
import { WorkflowPreview } from "@/components/market/WorkflowPreview";
import { Intro, IndexCards, Endcap, signup } from "@/components/market/Elements";
import { Resources } from "@/components/market/Resources";
import { flows, guides, industries, languages } from "@/lib/catalog";
import "./market.css";

type Params = { params: Promise<{ slug: string[] }> };
const pages: Record<string,string> = { voices:"Voice library", pricing:"Pricing", industries:"Industry templates", languages:"Languages", resources:"Resource library", docs:"Developer guide", api:"Developer guide", contact:"Contact", "partners/apply":"Partner application", partners:"Partners", agency:"Agency services", glossary:"Glossary", compare:"Compare calling workflows", blog:"Guides", privacy:"Privacy notice", terms:"Terms of use", refunds:"Billing & refunds", "free-ai-voice-agent":"Try a voice agent" };
function resolvePage(slug: string[]) {
  const [section,id] = slug;
  if(slug.length===2 && section==="product" && Object.hasOwn(flows,id)) return flows[id as keyof typeof flows].title;
  if(slug.length===2 && section==="industries") return industries.find(([key])=>key===id)?.[1];
  if(slug.length===2 && section==="languages") return languages.find(([key])=>key.toLowerCase()===id)?.[0];
  if(slug.length===2 && section==="resources") return guides.find(g=>g.slug===id)?.name;
  const path=slug.join("/");
  return Object.hasOwn(pages,path) ? pages[path] : undefined;
}
export async function generateMetadata({params}: Params): Promise<Metadata> {
  return {title:resolvePage((await params).slug) || "Page unavailable"};
}
function Content({slug}: {slug:string[]}) {
  const [section,id]=slug;
  const path = slug.join("/");
  if(section === "product") {
    const key=id as keyof typeof flows, flow=flows[key];
    return <><Intro tag={flow.title} title={flow.headline} description={flow.description} href={signup(flow.brief)}/><WorkflowPreview flow={key}/><Endcap/></>;
  }
  if(path === "voices") return <><Intro tag="Voice library" title="Find the voice for the job." description="Explore seven languages and listen to short examples across different kinds of business calls."/><VoiceGallery full/><Endcap/></>;
  if(path === "pricing") return <PricingPage/>;
  if(path === "industries") return <><Intro tag="Industry templates" title="Start with the calls you know." description="Choose a business workflow and adapt its brief to your team."/><IndexCards items={industries.map(([id,name,title])=>["/industries/"+id,name,title])}/></>;
  if(section === "industries") {
    const [,name,title,brief]=industries.find(([key])=>key===id)!;
    return <><Intro tag={name} title={title+"."} description={brief} href={signup(brief)} label="Use this brief"/><h2>Choose a calling workflow</h2><IndexCards items={Object.entries(flows).map(([key,f])=>["/product/"+key,f.title,f.description])}/></>;
  }
  if(path === "languages") return <><Intro tag="Languages" title="Speak your caller’s language." description="Choose a language to read a sample greeting and configure your first agent."/><IndexCards items={languages.map(([name,native])=>["/languages/"+name.toLowerCase(),native,name+" voice agents"])}/></>;
  if(section === "languages") {
    const [name,native,greeting]=languages.find(([lang])=>lang.toLowerCase()===id)!;
    return <><Intro tag={native} title={name+" voice agents."} description={"Set up a "+name+" agent for a new enquiry, a scheduled follow-up or an incoming call."} href={signup("Greet the caller, ask about their enquiry and record the best next step.",name)} label={"Build in "+name}/><div className="mk-greeting"><Headphones/><small>Sample opening · {name}</small><blockquote>{greeting}</blockquote><Link className="mk-link" href="/voices">Explore voice samples <ArrowRight size={16}/></Link></div></>;
  }
  if(["resources","blog","compare","glossary","api","docs"].includes(section)) return <Resources path={path} id={id}/>;
  if(path === "contact" || path === "partners/apply") {
    const partner=path === "partners/apply";
    return <><Intro tag={partner ? "Partners" : "Contact"} title={partner ? "Bring voice agents to your clients." : "Tell us about your calling needs."} description={partner ? "Share how your agency works and the clients you would like to support." : "Share your call volumes and the workflow you want to set up."}/><InquiryForm partner={partner}/></>;
  }
  if(path === "agency" || path === "partners") return <><Intro tag="Agency services" title="Design calling workflows for your clients." description="Start with a client’s enquiry process, adapt an industry brief and rehearse conversations before rollout." href="/partners/apply" label="Apply as a partner"/><IndexCards items={[["/industries","Browse industry briefs","Choose a practical starting point for each client."],["/pricing","Estimate monthly costs","Model talk time, voice quality and team capacity."],["/contact","Discuss a workflow","Share your requirements with the team."]]}/></>;
  if(path === "free-ai-voice-agent") return <><Intro tag="Workspace" title="Rehearse your first call." description="Write an agent brief, select a language and test a conversation with a fictional contact." href="/signup"/><Endcap/></>;
  const text: Record<string,string> = {privacy:"The installation stores account details, agent briefs, contacts, call records and submitted enquiries. A session cookie identifies your workspace. Microphone dictation uses your browser’s speech service when enabled. When an operator places a live test call, Vobiz connects the call, Sarvam transcribes the caller’s audio and generates text replies, and Cartesia turns those replies into audio. CallsWins stores the call status and text transcript.",terms:"CallsWins is an independently implemented voice-agent workspace. You are responsible for the data you add and the services you configure. Use fictional contacts for simulations. Place live test calls only to approved numbers with the recipient’s permission.",refunds:"The simulator does not collect payments. Pricing estimates illustrate possible running costs. Your connected providers bill live voice usage under their own plans. No payment method is required to use the local workspace."};
  return <Intro tag="Product information" title={pages[path]} description={text[path]}/>;
}
export default async function MarketPage({params}:Params) {
  const {slug}=await params;
  if(!resolvePage(slug)) notFound();
  return <div className="bd-public"><SiteHeader/><main id="main-content" tabIndex={-1} className="mk-main"><Content slug={slug}/></main><SiteFooter/></div>;
}
