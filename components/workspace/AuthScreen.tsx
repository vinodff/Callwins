"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, AudioLines, LoaderCircle, Play } from "lucide-react";
import { api, messageOf } from "./http";
import { Brand } from "./Brand";
import { hasAgentDraft, onboardingPreset, restoreConfirmedDraft, saveDraftForConfirmation } from "./agentDraft";

type AuthReply = { user?: { id: string; email?:string } | null; message?: string; url?:string; capabilities?:{google:boolean; recovery:boolean; testDemo?:boolean} };

function destination(query: URLSearchParams, email?:string) {
  const next = query.get("next");
  const preset=onboardingPreset(next);
  if (preset && next) return restoreConfirmedDraft(email,preset) || next;
  if (next && next.length<=1200 && /^\/workspace(?:\/[a-z-]+)?(?:\?[^#\\\r\n]*)?$/.test(next)) return next;
  if (query.get("draft")==="1") return hasAgentDraft(email) ? "/workspace/agents?draft=1" : restoreConfirmedDraft(email) || "/workspace";
  const draft = new URLSearchParams();
  for (const field of ["brief", "language", "voice"]) {
    const value = query.get(field);
    if (value) draft.set(field, value);
  }
  if (draft.size) {
    draft.set("new", "1");
    return "/workspace/agents?" + draft;
  }
  return restoreConfirmedDraft(email) || "/workspace";
}

export function AuthScreen({ mode }: { mode: "login" | "signup" }) {
  const [formMode,setFormMode] = useState<"signup"|"login"|"forgot"|"reset">(mode);
  const [capabilities,setCapabilities] = useState<AuthReply["capabilities"]>({google:false,recovery:false});
  const signup = formMode === "signup";
  const ordinary = formMode === "signup" || formMode === "login";
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let mounted = true;
    const p = new URLSearchParams(window.location.search);
    setQuery(window.location.search);
    const reset = p.get("reset") === "1";
    if (reset) setFormMode("reset");
    if (p.get("authError")) setError("The sign-in or recovery link expired. Start again to get a new link.");
    api<AuthReply>("/api/auth/me").then(result => {
      if (!mounted) return;
      if (result.capabilities) setCapabilities(result.capabilities);
      if (result.user && !reset) {
        if (p.get("oauth") === "complete") {
          let stored = "";
          try { stored = sessionStorage.getItem("taalpost.google.next") || ""; sessionStorage.removeItem("taalpost.google.next"); } catch { /* Storage is optional. */ }
          const continuation=stored && stored!=="/workspace" ? {next:stored} : undefined;
          window.location.replace(destination(new URLSearchParams(continuation),result.user.email));
        } else window.location.replace(destination(p,result.user.email));
      }
    }).catch(e => { if (mounted) setError(messageOf(e)); }).finally(() => { if (mounted) setReady(true); });
    return () => { mounted = false; };
  }, []);

  async function submit(kind: string, body: Record<string,unknown>) {
    if (busy) return;
    setBusy(kind); setError(""); setNotice("");
    try {
      const response = await api<AuthReply>("/api/auth/" + kind, body);
      if (kind === "google" && response.url) window.location.assign(response.url);
      else if (kind === "reset") {window.history.replaceState(null,"","/login");setQuery("");setFormMode("login");setNotice(response.message || "Password updated. Sign in with your new password.");setBusy("");}
      else if (response.user) window.location.assign(destination(new URLSearchParams(query),response.user.email));
      else {
        const params=new URLSearchParams(query);
        const saved=kind==="signup" && typeof body.email==="string" && saveDraftForConfirmation(body.email,params);
        const draftNotice=onboardingPreset(params.get("next"))==="shop"
          ? saved==="browser" ? " Your shop setup will open when you sign in on this browser." : saved==="tab" ? " Keep this tab open and sign in here to continue shop setup." : ""
          : saved==="browser" ? " Your agent draft will be here when you sign in on this browser." : saved==="tab" ? " Keep this tab open and sign in here to recover your agent draft." : "";
        setNotice((response.message || "Check your email to finish creating your account.")+draftNotice);
        setBusy("");
      }
    } catch (failure) {
      setError(messageOf(failure)); setBusy("");
    }
  }
  function onForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit(formMode, Object.fromEntries(new FormData(event.currentTarget)));
  }
  function google() {
    const next = destination(new URLSearchParams(query));
    let continuation: {next:string; resume?:boolean} = {next};
    try { sessionStorage.setItem("taalpost.google.next",next); continuation = {next:"/workspace",resume:true}; } catch { /* Use the signed server continuation if storage is unavailable. */ }
    void submit("google",continuation);
  }
  return <main className="bd-auth bd-root">
    <aside className="bd-auth-scene">
      <Brand />
      <div className="bd-auth-quote"><div className="bd-eyebrow"><span className="bd-dot" /> Voice workspace</div>
        <p>Make every<br />conversation <em>count.</em></p>
        <div className="bd-auth-wave" aria-hidden>{Array.from({length: 37}, (_, i) => <i key={i} style={{height: Math.round(12 + Math.abs(Math.sin(i * .31) * Math.cos(i * .87)) * 65) + "px"}} />)}</div>
      </div>
      <small>CallsWins · Voice operations</small>
    </aside>
    <section className="bd-auth-main"><Link className="bd-back" href="/"><ArrowLeft size={16} /> Back to home</Link>
      <div className="bd-auth-form"><span className="bd-auth-icon"><AudioLines size={26}/></span>
        <h1>{signup ? "Create your workspace" : formMode === "forgot" ? "Reset your password" : formMode === "reset" ? "Choose a new password" : "Welcome back"}</h1>
        <p>{signup ? "Start with an empty workspace. Add your business details and set up your first agent." : formMode === "forgot" ? "Enter your account email to request a recovery link." : formMode === "reset" ? "Set the password you will use to sign in." : "Sign in to your voice workspace."}</p>
        <form key={formMode} onSubmit={onForm} className="bd-form">
          {signup && <label>Your name<input name="name" autoComplete="name" placeholder="Asha Mehta" maxLength={80} required /></label>}
          {formMode !== "reset" && <label>Email address<input name="email" type="email" autoComplete="email" placeholder="you@company.com" maxLength={254} required /></label>}
          {formMode !== "forgot" && <label>{formMode === "reset" ? "New password" : "Password"}<input name="password" type="password" autoComplete={formMode !== "login" ? "new-password" : "current-password"} minLength={formMode !== "login" ? 8 : 1} maxLength={128} required placeholder={formMode !== "login" ? "At least 8 characters" : "Enter your password"} /></label>}
          {formMode === "login" && capabilities?.recovery && <div><button type="button" className="bd-textlink" onClick={()=>{setError("");setNotice("");setFormMode("forgot");}}>Forgot password?</button></div>}
          {error && <div className="bd-alert" role="alert">{error}</div>}
          {notice && <div className="bd-notice" role="status">{notice}</div>}
          <button className="bd-btn bd-primary full" disabled={!ready || !!busy}>{busy === formMode ? <LoaderCircle className="bd-spin" size={16}/> : null}{signup ? "Create account" : formMode === "forgot" ? "Send recovery email" : formMode === "reset" ? "Save new password" : "Sign in"}<ArrowRight size={16}/></button>
        </form>
        {ordinary ? <>{(capabilities?.google || capabilities?.testDemo) && <div className="bd-or"><span>or</span></div>}
        {capabilities?.google && <button className="bd-btn bd-secondary full bd-google" onClick={google} disabled={!ready || !!busy}>Continue with Google</button>}
        {capabilities?.testDemo && <button className="bd-btn bd-secondary full" onClick={() => void submit("demo", {})} disabled={!ready || !!busy}>{busy === "demo" ? <LoaderCircle className="bd-spin" size={15}/> : <Play size={15}/>} Try a demo workspace</button>}
        <p className="bd-auth-switch">{signup ? "Already have an account? " : "New to CallsWins? "}<Link href={(signup ? "/login" : "/signup") + query}>{signup ? "Sign in" : "Create an account"}</Link></p></> : <p className="bd-auth-switch"><button type="button" className="bd-textlink" onClick={()=>{setFormMode("login");setNotice("");setError("");setQuery("");window.history.replaceState(null,"","/login");}}>Return to sign in</button></p>}
      </div>
    </section>
  </main>;
}
