import Link from "next/link";
import { ArrowRight, AudioLines, Check, ChevronDown, Globe2, Headphones, SlidersHorizontal } from "lucide-react";
import { BriefBuilder } from "../components/public/BriefBuilder";
import { SiteHeader, SiteFooter } from "../components/public/SiteChrome";
import { channelLinks } from "../components/public/channels";
import { VoiceGallery } from "../components/public/VoiceGallery";
import { Walkthrough, PlatformDetails } from "../components/public/Walkthrough";
import { HeroSample } from "../components/public/HeroSample";
import propertyDemo from "../components/public/PropertyDemo.module.css";

export const metadata={alternates:{canonical:"/"}};

const questions=[
  ["How can I try a call?", "Create a workspace and save your first agent. You can then choose to practise a call and review its transcript."],
  ["Which languages are available?", "You can choose Hindi, English, Tamil, Telugu, Kannada, Malayalam, or Marathi. The voice library includes an opening line in each language."],
  ["Can I use a spreadsheet of contacts?", "Yes. Upload a CSV to rehearse a campaign, then review which contacts were reached in the simulation and what follow-up was suggested."],
  ["How do I try a real call?", "The live pilot lets approved operators call a consenting test number. Contact us to discuss setup for your business."],
  ["Will a practice call dial a customer?", "Practice calls run inside your workspace. Choose a live call from an approved calling setup to dial a test recipient."],
];

export default function Home() {
  return <div className="bd-public"><SiteHeader/><main id="main-content" tabIndex={-1}>
    <section className="tp-hero"><div className="bd-container">
      <div className="tp-hero-intro"><div className="tp-hero-title"><Link href="/languages" className="tp-greeting"><Globe2 size={14}/><span>7 languages</span><span className="tp-greeting-word" lang="hi">नमस्ते</span><ArrowRight size={12}/></Link>
      <h1>Follow up in your customer’s language.</h1>
      <p className="tp-hero-lead">Try a voice agent for enquiries, reminders, or callbacks. See what the customer said and what to do next.</p>
      <div className={propertyDemo.homeActions}>
        <Link className="bd-btn bd-btn-primary" href="/signup">Create a workspace <ArrowRight size={16} aria-hidden="true"/></Link>
        <Link className="tp-text-link" href="/signup?next=%2Fworkspace%2Fshop">Set up my shop <ArrowRight size={16} aria-hidden="true"/></Link>
        <a className="tp-text-link" href="#builder">Try a free practice call <ArrowRight size={16} aria-hidden="true"/></a>
        <Link className="tp-text-link" href="/site-visit-demo">Try a property call <ArrowRight size={16} aria-hidden="true"/></Link>
      </div></div><HeroSample/></div>
      <div className="tp-channel-strip">{channelLinks.map(({href,title,detail,icon:Icon})=><Link key={href} href={href}><span className="tp-channel-icon"><Icon size={18}/></span><span><strong>{title}</strong><small>{detail}</small></span></Link>)}</div>
      <BriefBuilder/>
      <div className="tp-hero-foot"><span><Check size={15}/> Private workspace</span><i/>No card needed<i/>Optional practice calls</div>
    </div></section>
    <Walkthrough/>
    <VoiceGallery/>
    <PlatformDetails/>
    <section className="tp-pricing-band"><div className="bd-container tp-section"><div className="tp-heading-copy"><p className="tp-kicker"><SlidersHorizontal size={15}/> Pricing</p><h2>Plan for your <em>call volume.</em></h2><p>Estimate talk time, compare voice tiers, and explore channel costs.</p></div><Link className="bd-btn bd-btn-light" href="/pricing">Explore pricing <ArrowRight size={16}/></Link></div></section>
    <section className="bd-container tp-section tp-faq"><div className="tp-heading-copy"><p className="tp-kicker"><Headphones size={15}/> Getting started</p><h2>Your first <em>few calls.</em></h2><Link className="tp-text-link" href="/contact">Ask about a live pilot <ArrowRight size={16}/></Link></div><div>{questions.map(([q,a])=><details key={q}><summary>{q}<ChevronDown size={17}/></summary><p>{a}</p></details>)}</div></section>
    <section className="tp-bottom-cta"><div className="bd-container"><AudioLines size={28}/><h2>Give your agent its first brief.</h2><a href="#builder" className="bd-btn bd-btn-primary">Create an agent <ArrowRight size={16}/></a></div></section>
  </main><SiteFooter/></div>;
}
