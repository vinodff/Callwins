import Link from "next/link";
import { ArrowRight, ArrowUpRight, AudioLines, Radio } from "lucide-react";

export function signup(brief:string, language="English") {
  return "/signup?"+new URLSearchParams({brief,language});
}
export function Intro({tag,title,description,href,label}: {tag:string;title:string;description:string;href?:string;label?:string}) {
  return <div className="mk-intro"><span className="mk-caption"><Radio size={14}/>{tag}</span><h1>{title}</h1><p>{description}</p>{href && <Link className="mk-cta" href={href}>{label || "Build an agent"} <ArrowRight size={17}/></Link>}</div>;
}
export function IndexCards({items}: {items:readonly (readonly [string,string,string])[]}) {
  return <div className="mk-cards">{items.map(([url,title,desc])=><Link key={url} className="mk-card" href={url}><h3>{title}<ArrowUpRight size={17}/></h3><p>{desc}</p></Link>)}</div>;
}
export function Endcap() {
  return <aside className="mk-end"><div><AudioLines aria-hidden="true"/><h2>Try it with your own brief.</h2></div><Link className="mk-cta" href="/signup">Open a workspace <ArrowRight size={16}/></Link></aside>;
}
