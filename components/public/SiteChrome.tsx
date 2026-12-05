"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, ChevronDown, Menu, X } from "lucide-react";
import { channelLinks } from "./channels";
import "../../app/public.css";

export function BrandMark() {
  return <span className="tp-logo"><span className="tp-logo-icon" aria-hidden="true"><i/><i/><i/><i/></span>CallsWins</span>;
}

export function SiteHeader() {
  const [mobile, setMobile] = useState(false);
  const [products, setProducts] = useState(false);
  const nav = useRef<HTMLElement>(null);
  const productMenu = useRef<HTMLDivElement>(null);
  const productButton = useRef<HTMLButtonElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const dismiss = (event: PointerEvent) => {
      if (!productMenu.current?.contains(event.target as Node)) setProducts(false);
      if (!nav.current?.contains(event.target as Node)) setMobile(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (products) { setProducts(false); productButton.current?.focus(); }
      else if (mobile) { setMobile(false); menuButton.current?.focus(); }
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", dismiss); document.removeEventListener("keydown", onKey); };
  }, [mobile, products]);
  function close() { setMobile(false); setProducts(false); }
  useEffect(() => { if (mobile) productButton.current?.focus(); }, [mobile]);
  return <header className="tp-header" ref={nav} onBlur={event=>{if (!event.currentTarget.contains(event.relatedTarget)) close();}}>
    <a className="tp-skip" href="#main-content">Skip to content</a>
    <div className="tp-nav">
      <Link href="/" aria-label="CallsWins home" onClick={close}><BrandMark/></Link>
      <nav id="tp-nav-links" aria-label="Main navigation" className={'tp-nav-links' + (mobile ? ' tp-open' : '')}>
        <div className="tp-product-menu" ref={productMenu}>
          <button ref={productButton} type="button" aria-expanded={products} aria-controls="tp-product-links" onClick={() => setProducts(!products)}>Product <ChevronDown size={14}/></button>
          <div id="tp-product-links" className="tp-dropdown" hidden={!products}>{channelLinks.map(({href,title,detail,icon:Icon}) => <Link key={href} href={href} onClick={close}><Icon size={18}/><span>{title}<small>{detail}</small></span></Link>)}</div>
        </div>
        {[["Voices","/voices"],["Pricing","/pricing"],["Industries","/industries"],["Docs","/docs"],["Contact","/contact"]].map(([label,url]) => <Link href={url} onClick={close} key={url}>{label}</Link>)}
        <Link className="tp-mobile-login" href="/login" onClick={close}>Sign in</Link>
      </nav>
      <div className="tp-nav-actions">
        <Link className="tp-desktop-login" href="/login">Sign in</Link>
        <Link className="bd-btn bd-btn-primary tp-nav-cta" href="/signup">Start free <ArrowRight size={14}/></Link>
        <button type="button" ref={menuButton} className="tp-menu-toggle" onClick={() => {setMobile(!mobile); setProducts(false);}} aria-controls="tp-nav-links" aria-expanded={mobile} aria-label={mobile ? "Close navigation" : "Open navigation"}>{mobile ? <X size={21}/> : <Menu size={21}/>}</button>
      </div>
    </div>
  </header>;
}

export function SiteFooter() {
  const links = [
    ["Product",[["Instant leads","/product/instant-leads"],["Bulk campaigns","/product/campaigns"],["Inbound calls","/product/inbound"],["Voice library","/voices"],["Pricing","/pricing"]]],
    ["Explore",[["Industries","/industries"],["Languages","/languages"],["Resources","/resources"],["Glossary","/glossary"],["Compare workflows","/compare"]]],
    ["CallsWins",[["Documentation","/docs"],["Contact","/contact"],["Agency services","/agency"],["Partners","/partners/apply"],["Sign in","/login"]]],
  ] as const;
  return <footer className="tp-footer"><div className="bd-container">
    <div className="tp-footer-grid"><div><Link href="/" aria-label="CallsWins home"><BrandMark/></Link><p>A multilingual calling desk for Indian businesses.</p></div>
    {links.map(([title,items]) => <div key={title}><h3>{title}</h3>{items.map(([label,href]) => <Link key={href} href={href}>{label}</Link>)}</div>)}</div>
    <div className="tp-footer-base"><span>© {new Date().getFullYear()} CallsWins</span><Link href="/privacy">Privacy</Link><Link href="/terms">Terms</Link><Link href="/refunds">Billing and refunds</Link></div>
  </div></footer>;
}
