"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Activity, AudioLines, Bell, BookUser, CalendarClock, Check, ChevronRight, CircleAlert, CreditCard, LayoutDashboard, LogOut, Menu, MessagesSquare, Plug, Radio, Settings2, Store, X, Zap } from "lucide-react";
import type { Command, Workspace } from "../../lib/types";
import { Agents } from "./Agents";
import { Campaigns } from "./Campaigns";
import { Contacts } from "./Records";
import { Calls } from "./Calls";
import { Settings } from "./Settings";
import { Leads } from "./Leads";
import { FollowUps } from "./FollowUps";
import { PhoneNumbers } from "./Numbers";
import { Connections } from "../workspace-extra/Connections";
import { Usage } from "../workspace-extra/Usage";
import { Overview } from "./Overview";
import { Shop } from "./Shop";
import { api, messageOf, RequestError } from "./http";
import { Brand } from "./Brand";
import type { LiveAccess } from "./LiveCalls";
import { sectionHref, type Section } from "./navigation";
import { Feedback } from "./ui";
import shopStyles from "./Shop.module.css";

const noLiveAccess:LiveAccess = {enabled:false,canManageRecipients:false,numbers:[]};
type LiveCheck = {state:"loading" | "failed"} | {state:"ready";access:LiveAccess};

const nav = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "shop", label: "My shop", icon: Store },
  { id: "agents", label: "Voice agents", icon: AudioLines },
  { id: "leads", label: "Instant leads", icon: Zap },
  { id: "follow-ups", label: "Follow-ups", icon: CalendarClock },
  { id: "campaigns", label: "Campaigns", icon: Radio },
  { id: "contacts", label: "Contacts", icon: BookUser },
  { id: "calls", label: "Conversations", icon: MessagesSquare },
  { id: "connections", label: "Integrations", icon: Plug },
  { id: "usage", label: "Billing & usage", icon: CreditCard },
  { id: "settings", label: "Settings", icon: Settings2 },
] as const;

export function WorkspaceApp({ section, campaignWorker }: { section: Section; campaignWorker:boolean }) {
  const router = useRouter();
  const [data, setData] = useState<Workspace | null>(null);
  const [liveCheck,setLiveCheck]=useState<LiveCheck>({state:"loading"});
  const [liveRetry,setLiveRetry]=useState(0);
  const live=liveCheck.state==="ready" ? liveCheck.access : noLiveAccess;
  const identity=data?.profile.id;
  useEffect(()=>{
    if (!identity) return;
    let active=true;
    void api<LiveAccess>("/api/live?capabilities=1").then(access=>{if(active)setLiveCheck({state:"ready",access});}).catch(()=>{if(active)setLiveCheck({state:"failed"});});
    return ()=>{active=false;};
  },[identity,liveRetry]);
  function retryLiveCheck() {
    setLiveCheck({state:"loading"});
    setLiveRetry(value=>value+1);
  }
  const updateRecipients=useCallback((numbers:string[])=>{
    setLiveCheck(previous=>previous.state==="ready"
      ? {state:"ready",access:{...previous.access,numbers,enabled:previous.access.canManageRecipients && numbers.length>0}}
      : previous);
  },[]);
  const [failure, setFailure] = useState("");
  const [refreshError,setRefreshError]=useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const openDrawerButton = useRef<HTMLButtonElement>(null);
  const closeDrawerButton = useRef<HTMLButtonElement>(null);
  const navigation = useRef<HTMLElement>(null);
  const updating = useRef(false);
  const locked = useRef(false);
  const readVersion=useRef(0);
  const hasLoaded=useRef(false);
  const [tickError, setTickError] = useState("");
  const routeToLogin = useCallback(() => {
    router.replace("/login?next=" + encodeURIComponent(window.location.pathname + window.location.search));
  }, [router]);
  const load = useCallback(async () => {
    if (locked.current) return;
    const version=++readVersion.current;
    setFailure("");
    setRefreshError("");
    try {
      const latest=await api<Workspace>("/api/workspace");
      if (version!==readVersion.current) return;
      hasLoaded.current=true;
      setData(latest);
    } catch (e) {
      if (version!==readVersion.current) return;
      if (e instanceof RequestError && e.status===401) routeToLogin();
      else if (hasLoaded.current) setRefreshError(messageOf(e));
      else setFailure(messageOf(e));
    }
  }, [routeToLogin]);
  const liveTasks=section==="follow-ups" || section==="shop" || section==="leads" ? section : "";
  const hasShop=!!data?.shop;
  useEffect(() => { void load(); }, [load,liveTasks]);
  useEffect(()=>{
    if (!hasShop && section!=="shop" && section!=="leads") return;
    let pending=false;
    const refresh=async ()=>{
      if (document.hidden || pending || updating.current || locked.current) return;
      pending=true;
      try {await load();} finally {pending=false;}
    };
    const timer=hasShop || section==="leads" ? window.setInterval(refresh,30_000) : undefined;
    window.addEventListener("focus",refresh);
    document.addEventListener("visibilitychange",refresh);
    return ()=>{
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange",refresh);
      window.removeEventListener("focus",refresh);
    };
  },[load,section,hasShop]);
  useEffect(() => { setDrawer(false); setNotice(""); setError(""); }, [section]);
  useEffect(() => {
    if (!drawer) return;
    const media=window.matchMedia("(max-width: 740px)");
    const resize=()=>{if (!media.matches) setDrawer(false);};
    const previousOverflow=document.body.style.overflow;
    document.body.style.overflow="hidden";
    closeDrawerButton.current?.focus();
    function onKey(event:KeyboardEvent) {
      if (event.key==="Escape") {event.preventDefault();setDrawer(false);return;}
      if (event.key!=="Tab" || !navigation.current) return;
      const focusable=Array.from(navigation.current.querySelectorAll<HTMLElement>("a[href], button:not(:disabled)"));
      const first=focusable[0], last=focusable[focusable.length-1];
      if (event.shiftKey && document.activeElement===first) {event.preventDefault();last?.focus();}
      else if (!event.shiftKey && document.activeElement===last) {event.preventDefault();first?.focus();}
    }
    document.addEventListener("keydown",onKey);
    media.addEventListener("change",resize);
    return () => {
      document.removeEventListener("keydown",onKey);
      media.removeEventListener("change",resize);
      document.body.style.overflow=previousOverflow;
      if (media.matches) openDrawerButton.current?.focus();
    };
  }, [drawer]);
  useEffect(() => {
    if (!notice) return;
    const timeout = setTimeout(() => setNotice(""), 4500);
    return () => clearTimeout(timeout);
  }, [notice]);

  async function mutate(command: Command, success?: string) {
    if (locked.current) return false;
    locked.current = true;
    readVersion.current++;
    setBusy(true); setError(""); setNotice(""); setTickError("");setRefreshError("");
    try {
      while (updating.current) await new Promise(resolve => setTimeout(resolve, 30));
      setData(await api<Workspace>("/api/workspace", command));
      if (success) setNotice(success);
      return true;
    } catch (e) {
      if (e instanceof RequestError && e.status === 401) routeToLogin(); else setError(messageOf(e));
      if (e instanceof RequestError && e.status===409 && (command.type==="shop.alert.read" || command.type==="shop.request.update" || command.type==="shop.save")) {
        try {setData(await api<Workspace>("/api/workspace"));}
        catch (refreshFailure) {
          if (refreshFailure instanceof RequestError && refreshFailure.status===401) routeToLogin();
          else setRefreshError(messageOf(refreshFailure));
        }
      }
      return false;
    } finally { locked.current = false; setBusy(false); }
  }
  const running = data?.campaigns.filter(c => c.status === "running").map(c => c.id).join(",") || "";
  useEffect(() => {
    if (!running || tickError) return;
    let active = true;
    const tick = setInterval(async () => {
      if (updating.current || locked.current) return;
      updating.current = true;
      readVersion.current++;
      try {
        if (campaignWorker) {
          const next=await api<Workspace>("/api/workspace");
          if (active) setData(next);
          return;
        }
        for (const id of running.split(",")) {
          if (!active || locked.current) break;
          const next = await api<Workspace>("/api/workspace", { type: "campaign.step", id });
          if (active) setData(next);
        }
      } catch (e) {
        if (active) {
          if (e instanceof RequestError && e.status === 401) routeToLogin(); else setTickError(messageOf(e));
        }
      } finally { updating.current = false; }
    }, 1800);
    return () => { active = false; clearInterval(tick); };
  }, [running, routeToLogin, tickError, campaignWorker]);
  async function logout() {
    try { await api("/api/auth/logout", {}); window.location.assign("/"); }
    catch (e) { setError(messageOf(e)); }
  }
  const selected = nav.find(item => item.id === section)!;
  const missedAlerts=data?.shopRequests?.filter(row=>row.source==="missed-call" && row.status==="open" && row.ownerAlertAt && !row.alertReadAt).length ?? 0;
  const props = data ? {data, mutate, busy} : null;
  return <Feedback.Provider value={error}><div className="bd-shell bd-root">
    <a className="bd-skip" href="#workspace-main">Skip to content</a>
    {drawer && <button aria-label="Close navigation" tabIndex={-1} className="bd-shade" onClick={() => setDrawer(false)}/>}
    <aside id="workspace-navigation" ref={navigation} role={drawer ? "dialog" : undefined} aria-modal={drawer || undefined} className={"bd-sidebar" + (drawer ? " open" : "")} aria-label="Workspace navigation">
      <div className="bd-side-top"><Brand /><button ref={closeDrawerButton} className="bd-icon bd-mobile" onClick={() => setDrawer(false)} aria-label="Close menu"><X size={18}/></button></div>
      <div className="bd-nav-caption">Workspace</div>
      <nav>{nav.map(({ id, label, icon: Icon }) => <Link key={id} aria-current={section === id ? "page" : undefined} className={section === id ? "active" : ""} href={sectionHref(id)} onClick={() => setDrawer(false)}><Icon size={18}/>{label}</Link>)}</nav>
      <div className="bd-sidebar-foot"><span className="bd-avatar">{data?.profile.name.slice(0,1).toUpperCase() || "W"}</span><div><b>{data?.profile.name || "Workspace"}</b><small>Personal workspace</small></div><button className="bd-icon" onClick={() => void logout()} aria-label="Sign out" title="Sign out"><LogOut size={16}/></button></div>
    </aside>
    <main id="workspace-main" tabIndex={-1} inert={drawer} className="bd-main">
      <div className="bd-topbar"><div><button ref={openDrawerButton} className="bd-mobile bd-icon" aria-label="Open navigation" aria-controls="workspace-navigation" aria-expanded={drawer} onClick={() => setDrawer(true)}><Menu size={20}/></button><span>Workspace</span><ChevronRight size={14}/><strong>{selected.label}</strong></div>
        {identity && (liveCheck.state==="failed" ? <button type="button" className="bd-textlink" onClick={retryLiveCheck}>Retry call setup</button> :
          liveCheck.state==="loading" ? <span className="bd-sim" role="status">Checking call access…</span> :
          live.canManageRecipients && !live.enabled ? <Link className="bd-sim" href="/workspace/connections#phone-numbers">Add a test number</Link> :
          <span className="bd-sim"><span className="bd-dot" aria-hidden="true"/> {live.enabled ? "Live test setup" : "Calling setup needed"}</span>)}
      </div>
      <div className="bd-content">
        {section!=="shop" && missedAlerts>0 && <div className={shopStyles.alertBanner}><Bell size={20} aria-hidden="true"/>
          <strong role="status">{missedAlerts} new missed {missedAlerts===1 ? "call" : "calls"}</strong>
          <Link className="bd-textlink" href="/workspace/shop?view=missed-calls#missed-calls">Review missed calls</Link>
        </div>}
        {error && <div className="bd-alert" role="alert"><CircleAlert size={16}/>{error}<button type="button" aria-label="Dismiss error" className="bd-icon" onClick={() => setError("")}><X size={15}/></button></div>}
        {refreshError && <div className="bd-alert" role="alert">{refreshError}<button type="button" className="bd-textlink" onClick={()=>void load()}>Refresh workspace</button></div>}
        {tickError && <div className="bd-alert" role="alert">{tickError}<button onClick={() => setTickError("")} className="bd-textlink">Retry processing</button></div>}
        {failure ? <div className="bd-empty"><h2>Workspace unavailable</h2><p role="alert">{failure}</p><button className="bd-btn bd-primary" onClick={() => void load()}>Try again</button></div> : !props ? <div className="bd-loading" role="status"><Activity size={24}/> Loading your workspace…</div> :
          section === "overview" ? <Overview {...props} live={live}/> : section === "shop" ? <Shop {...props} canManageRecipients={live.canManageRecipients}/> : section === "agents" ? <Agents {...props} live={live} onNumbersChange={updateRecipients}/> : section === "leads" ? <Leads {...props} live={live} onNumbersChange={updateRecipients}/> : section === "follow-ups" ? <FollowUps {...props}/> : section === "campaigns" ? <Campaigns {...props} campaignWorker={campaignWorker} live={live}/> : section === "contacts" ? <Contacts {...props}/> : section === "calls" ? <Calls {...props} liveEnabled={live.enabled || live.canManageRecipients}/> : section === "usage" ? <Usage {...props}/> : section === "connections" ? <Connections {...props} phoneNumbers={live.canManageRecipients ? <PhoneNumbers fixedRecipient={live.fixedRecipient} numbers={live.numbers} onNumbersChange={updateRecipients}/> : undefined}/> : <Settings {...props}/>}
      </div>
      {notice && <div className="bd-toast" role="status"><Check size={17}/>{notice}</div>}
    </main>
  </div></Feedback.Provider>;
}
