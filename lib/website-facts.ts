import { parse, type DefaultTreeAdapterTypes } from "parse5";
import { shopFactLimits } from "./shop-facts";
import type { ShopFacts } from "./types";

export type WebsitePage = {url:string; html:string};
export type WebsiteFacts = Partial<Record<keyof ShopFacts,{value:string;source:string}>>;
type Element = DefaultTreeAdapterTypes.Element;
type Node = DefaultTreeAdapterTypes.Node;
type Structured = Record<string,unknown>;

const ignoredContent=new Set(["head","script","style","template","noscript","svg","iframe","canvas","select","button"]);
const ignoredFacts=new Set([...ignoredContent,"nav","del","s","strike"]);
const hourPattern=/(?:\p{Nd}{1,2}:\p{Nd}{2}|\p{Nd}{1,2}\s*(?:am|pm|a\.m\.|p\.m\.)\b|\b24\s*(?:hours|\/\s*7)\b)/iu;
const moneyPattern=/(?:[₹$€£¥]|\b(?:inr|usd|eur|gbp|rs\.?))\s*\p{Nd}|\p{Nd}(?:[.,]\p{Nd}+)?\s*(?:[₹$€£¥]|\b(?:inr|usd|eur|gbp)\b)/iu;
const namePattern=/^(?:https?:|www\.|home$|welcome$|about us$|wordpress$|shopify$|wix$|website$)/i;
const businessType=/(?:^Organization$|^Corporation$|LocalBusiness$|Business$|Store$|Restaurant$|CafeOrCoffeeShop$|Bakery$|BarOrPub$|Hotel$|Motel$|Hostel$|LodgingBusiness$|Dentist$|Physician$|Pharmacy$|Hospital$|MedicalClinic$|HairSalon$|DaySpa$|HealthClub$|AutoRepair$|Electrician$|Plumber$|Locksmith$|RealEstateAgent$|InsuranceAgency$|TravelAgency$|EducationalOrganization$|School$|ProfessionalService$)/;
const dimensions=["name","hours","address","services","priceNotes"] as const;

function clean(value:unknown,limit:number):string|undefined {
  if(typeof value!=="string")return;
  const text=value.replace(/[\p{Cc}\p{Z}]+/gu," ").replace(/[\u202a-\u202e\u2066-\u2069]/gu,"").trim();
  return text && text.length<=limit && !/[<>]/.test(text) ? text : undefined;
}

function structured(value:unknown):Structured|undefined {
  return value && typeof value==="object" && !Array.isArray(value) ? value as Structured : undefined;
}

function list(value:unknown):unknown[] {
  return Array.isArray(value) ? value.slice(0,40) : value==null ? [] : [value];
}

function types(value:Structured):string[] {
  return list(value["@type"]).flatMap(entry=>typeof entry==="string" ? [entry.split(/[/#]/).at(-1)!] : []);
}

function unique(values:(string|undefined)[],max:number) {
  const combined:string[]=[];
  for(const value of new Set(values)) {
    if(value && [...combined,value].join(". ").length<=max) combined.push(value);
  }
  return combined.join(". ") || undefined;
}

function attr(node:Element,key:string) {
  return node.attrs.find(attribute=>attribute.name===key)?.value;
}

function hidden(node:Element,ignore:Set<string>) {
  return ignore.has(node.tagName) || attr(node,"hidden")!==undefined
    || attr(node,"aria-hidden")==="true" || /(?:^|\s)line-through(?:\s|$)/.test(attr(node,"class") || "")
    || /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden|text-decoration(?:-line)?\s*:\s*line-through)(?:\s|;|$)/i.test(attr(node,"style") || "");
}

function traverse(root:Node,visit:(node:Node)=>boolean|void) {
  const stack=[root];
  while(stack.length) {
    const node=stack.pop()!;
    if(visit(node)===false || !("childNodes" in node))continue;
    for(let index=node.childNodes.length-1;index>=0;index--) stack.push(node.childNodes[index]);
  }
}

function visibleText(root:Node,limit=1000) {
  let text="";
  traverse(root,node=>{
    if("tagName" in node && hidden(node,ignoredFacts))return false;
    if("value" in node && text.length<=limit)text+=" "+node.value;
  });
  return clean(text,limit)?.replace(/\s+([,.।])/g,"$1");
}

function jsonNodes(value:unknown):Structured[] {
  const nodes:Structured[]=[];
  function collect(input:unknown,depth:number) {
    if(depth>3 || nodes.length>=80)return;
    for(const entry of list(input)) {
      const node=structured(entry);
      if(!node || nodes.length>=80) continue;
      nodes.push(node);
      collect(node["@graph"],depth+1);
      if(types(node).includes("WebPage"))collect(node.mainEntity,depth+1);
    }
  }
  collect(value,0);
  return nodes;
}

function publishedAddress(value:unknown) {
  if(typeof value==="string")return clean(value,shopFactLimits.address);
  const addr=structured(value);
  if(!addr || !clean(addr.streetAddress,160))return;
  return clean(["streetAddress","addressLocality","addressRegion","postalCode","addressCountry"]
    .map(key=>clean(addr[key],160) || clean(structured(addr[key])?.name,70)).filter(Boolean).join(", "),shopFactLimits.address);
}

function structuredHours(business:Structured) {
  const direct=list(business.openingHours).map(raw=>clean(raw,shopFactLimits.hours)).filter(value=>value && hourPattern.test(value));
  const specifications=list(business.openingHoursSpecification).flatMap(raw=>{
    const rules=structured(raw);
    const days=list(rules?.dayOfWeek).flatMap(day=>typeof day==="string" && /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)$/.test(day.split(/[/#]/).at(-1)!) ? [day.split(/[/#]/).at(-1)!] : []);
    const opens=clean(rules?.opens,8), closes=clean(rules?.closes,8);
    const clock=/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/;
    if(!days.length || !opens || !closes || !clock.test(opens) || !clock.test(closes))return [];
    return [days.join(", ")+": "+opens+" to "+closes];
  });
  return unique(direct.length ? direct : specifications,shopFactLimits.hours);
}

function relatedOffers(business:Structured|undefined, nodes:Structured[]):Structured[] {
  if(!business)return [];
  const seen=new Set<Structured>();
  const byId=new Map(nodes.filter(node=>typeof node["@id"]==="string").map(node=>[node["@id"],node]));
  const offers:Structured[]=[];
  function collect(values:unknown,depth:number) {
    if(depth>5)return;
    for(const value of list(values)) {
      const entry=structured(value);
      if(!entry)continue;
      const item=byId.get(entry["@id"]) ?? entry;
      if(seen.has(item) || seen.size>=80)continue;
      seen.add(item);
      if(types(item).includes("Offer") || types(item).includes("Service"))offers.push(item);
      collect(item.itemListElement,depth+1);
      collect(item.item ?? item.offers,depth+1);
    }
  }
  collect(business.makesOffer,0);
  collect(business.hasOfferCatalog,0);
  return offers;
}

function offerName(offer:Structured) {
  const item=structured(offer.itemOffered);
  if(item && types(item).includes("Service"))return clean(item.name,150);
  if(types(offer).includes("Service"))return clean(offer.name,150);
  return;
}

function offerPrice(offer:Structured, fallback?:string) {
  const currency=clean(offer.priceCurrency,3);
  const price=clean(typeof offer.price==="number" ? String(offer.price) : offer.price,22);
  const label=clean(structured(offer.itemOffered)?.name ?? offer.name ?? fallback,90);
  if(currency && /^[A-Z]{3}$/.test(currency) && price && /^\d+(?:[.,]\d+)*$/.test(price) && label)return label+" "+currency+" "+price;
}

function publishedSoftware(nodes:Structured[],business:Structured|undefined,pageUrl:string) {
  const site=new URL(pageUrl);
  for(const node of nodes) {
    if(!types(node).includes("SoftwareApplication"))continue;
    const publisher=structured(node.publisher)?.["@id"];
    const publishedUrl=clean(node.url,2048);
    try {
      if(!publishedUrl)continue;
      const application=new URL(publishedUrl,site);
      if(application.origin!==site.origin)continue;
      if(business?.["@id"] && publisher && publisher!==business["@id"])continue;
      if(!business && application.pathname!==site.pathname)continue;
      return node;
    } catch {/* Ignore a malformed structured URL. */}
  }
}

function publishedPricing(nodes:Structured[]) {
  for(const node of nodes) {
    if(!types(node).includes("FAQPage"))continue;
    for(const raw of list(node.mainEntity)) {
      const question=structured(raw);
      if(!question || !types(question).includes("Question"))continue;
      const label=clean(question.name,140);
      if(!label || !/^(?:how much (?:does|do)\b.*\b(?:cost|charge)\b|what (?:is|are)\s+(?:(?:the|your|our)\s+)?(?:prices?|cost|rates?)\b|pricing\b)/i.test(label))continue;
      const answer=clean(structured(question.acceptedAnswer)?.text,shopFactLimits.priceNotes);
      if(answer && moneyPattern.test(answer))return answer;
    }
  }
}

type Section = "hours"|"address"|"services"|"priceNotes";
function sectionHeading(value:string):Section|undefined {
  const label=value.replace(/[.:：]\s*$/,"").toLowerCase();
  if(/^(?:(?:our |store |office |shop |business |opening |working |operating |support )?hours|opening times|timings|phone support|खुलने का समय|दुकान का समय|పని వేళలు|షాప్ టైమింగ్స్)$/.test(label))return "hours";
  if(/^(?:(?:our |store |shop |street |office )?address|operating office|find us|visit us|हमारा पता|పని చిరునామా|మా అడ్రస్)$/.test(label))return "address";
  if(/^(?:our services|services|what we do|services we offer|हमारी सेवाएँ|सेवाएं|మా సేవలు|సేవలు)$/.test(label))return "services";
  if(/^(?:pricing|prices|our prices|price list|rates|our rates|plans and pricing|रेट|कीमतें|ధరలు|రేట్లు)$/.test(label))return "priceNotes";
}

function pageFacts(page:WebsitePage) {
  const doc=parse(page.html);
  const pricingPage=/\/(?:pricing|prices|plans|rates)\/?$/i.test(new URL(page.url).pathname);
  const nodes:Structured[]=[];
  let siteName:string|undefined,title:string|undefined,hero:string|undefined,address:string|undefined;
  const visible:Partial<Record<Section,string[]>>={};
  let sections:{level:number;kind:Section}[]=[];
  let itemLabel:string|undefined;
  function push(key:Section,value:string) {
    const values=visible[key] ??= [];
    if(values.length<16 && value.length<=shopFactLimits[key])values.push(value);
  }
  traverse(doc,node=>{
    if(!("tagName" in node))return;
    const tag=node.tagName;
    if(tag==="script" && attr(node,"type")?.toLowerCase().split(";")[0].trim()==="application/ld+json") {
      if(nodes.length>=80)return false;
      const text=node.childNodes.map(child=>"value" in child ? child.value : "").join("");
      if(text.length<=65_536)try {nodes.push(...jsonNodes(JSON.parse(text)));} catch {/* Invalid markup supplies no facts. */}
      return false;
    }
    if(tag==="meta" && (attr(node,"property")==="og:site_name" || attr(node,"name")==="application-name")) {
      const name=clean(attr(node,"content"),shopFactLimits.name);
      if(name && !namePattern.test(name))siteName ??= name;
    }
    if(tag==="title")title ??= visibleText(node,180);
    if(tag!=="head" && hidden(node,ignoredFacts))return false;
    if(!/^(?:h[1-6]|address|p|li|dd|td|dt|div)$/.test(tag))return;
    // Inspect leaf text so a large layout or hidden section cannot become a fact.
    if(tag==="div" && node.childNodes.some(child=>"tagName" in child && /^(?:div|section|main|aside|h[1-6]|p|ol|ul|dl|table|article|header|footer|address)$/.test(child.tagName)))return;
    const text=visibleText(node,500);
    if(!text)return;
    if(tag==="h1")hero ??= text;
    if(tag==="address" && /\p{Nd}|,/u.test(text))address ??= clean(text,shopFactLimits.address);
    if(/^h[1-6]$/.test(tag)) {
      const level=Number(tag.at(-1));
      sections=sections.filter(section=>section.level<level);
      const kind=sectionHeading(text);
      if(kind) {sections.push({kind,level});itemLabel=undefined;return;}
      itemLabel=clean(text,120);
    }
    const inline=/^([^:：]{2,35})[:：]\s*(.+)$/.exec(text);
    const label=inline && sectionHeading(inline[1]);
    const key=label || sections.at(-1)?.kind || (pricingPage ? "priceNotes" : undefined);
    const detail=label ? inline![2] : text;
    if(key==="hours" && hourPattern.test(detail))push(key,detail);
    if(key==="address" && /\p{Nd}|,/u.test(detail))push(key,detail);
    if(key==="services" && !sectionHeading(text))push(key,detail);
    if(key==="priceNotes" && moneyPattern.test(detail)) {
      const amountOnly=/^[₹$€£¥\d.\s,]+(?:\s*\/\s*\w+)?$/u.test(detail);
      push(key,amountOnly && itemLabel && !moneyPattern.test(itemLabel) ? itemLabel+": "+detail : detail);
    }
  });
  const businesses=nodes.filter(node=>types(node).some(type=>businessType.test(type)));
  const business=businesses.find(node=>types(node).some(type=>type!=="Organization" && type!=="Corporation")) ?? businesses[0];
  const offers=relatedOffers(business,nodes);
  const structuredName=clean(business?.name,shopFactLimits.name);
  const software=publishedSoftware(nodes,business,page.url);
  const applicationName=clean(software?.name,shopFactLimits.name);
  const applicationPrices=list(software?.offers).flatMap(raw=>{
    const offer=structured(raw);
    return offer && types(offer).includes("Offer") ? [offerPrice(offer,applicationName)] : [];
  });
  const shortHero=clean(hero,shopFactLimits.name);
  const matchedTitle=shortHero && title?.split(/\s+[-|–—·]\s+/).includes(shortHero) && !namePattern.test(shortHero) ? shortHero : undefined;
  const priceRange=clean(business?.priceRange,shopFactLimits.priceNotes);
  return {
    name:(structuredName && !namePattern.test(structuredName) ? structuredName : undefined)
      || siteName || (applicationName && !namePattern.test(applicationName) ? applicationName : undefined) || matchedTitle,
    hours:(business && structuredHours(business)) || unique(visible.hours ?? [],shopFactLimits.hours),
    address:publishedAddress(business?.address) || address || visible.address?.[0],
    services:unique(offers.map(offerName),shopFactLimits.services) || clean(software?.description,shopFactLimits.services)
      || unique(visible.services ?? [],shopFactLimits.services) || clean(business?.description,shopFactLimits.services),
    priceNotes:unique([...offers.map(offer=>offerPrice(offer)),...applicationPrices],shopFactLimits.priceNotes)
      || publishedPricing(nodes)
      || (priceRange && moneyPattern.test(priceRange) ? priceRange : undefined)
      || unique(visible.priceNotes ?? [],shopFactLimits.priceNotes),
  };
}

export function extractWebsiteFacts(pages:readonly WebsitePage[]):WebsiteFacts {
  const facts:WebsiteFacts={};
  for(const page of pages.slice(0,3)) {
    const found=pageFacts(page);
    for(const key of dimensions) {
      const value=found[key];
      if(!facts[key] && value)facts[key]={value,source:page.url};
    }
  }
  return facts;
}

export function websiteRelevantLinks(page:WebsitePage):string[] {
  const start=new URL(page.url);
  const ranked=new Map<string,number>();
  traverse(parse(page.html),node=>{
    if(!("tagName" in node))return;
    if(hidden(node,ignoredContent))return false;
    if(node.tagName!=="a")return;
    const href=attr(node,"href")?.trim();
    if(!href || href.startsWith("#"))return;
    try {
      const link=new URL(href,start);
      if(link.origin!==start.origin || link.protocol!=="https:" || link.username || link.password || link.search
        || /\.(?:pdf|zip|jpg|png|webp|xml|json)$/i.test(link.pathname))return;
      link.hash="";
      if(link.pathname===start.pathname)return;
      const words=decodeURIComponent(link.pathname).replace(/[/_-]+/g," ")+" "+(visibleText(node,100) || "");
      const candidates=[/\b(?:pricing|rates|plans|price list|menu)\b/i,/\b(?:contact|hours|location|locations)\b/i,/\b(?:services|features|service list|what we do)\b/i];
      const index=candidates.findIndex(pattern=>pattern.test(words));
      if(index!==-1)ranked.set(link.href,index);
    } catch {/* Ignore malformed links. */}
  });
  const links:string[]=[];
  const categories=new Set<number>();
  for(const [url,category] of [...ranked].sort((a,b)=>a[1]-b[1])) {
    if(categories.has(category))continue;
    categories.add(category);
    links.push(url);
    if(links.length===2)break;
  }
  return links;
}
