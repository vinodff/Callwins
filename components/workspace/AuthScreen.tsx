"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, AudioLines, LoaderCircle, Play } from "lucide-react";
import { canonicalPhone } from "../../lib/phone";
import { api, messageOf, RequestError } from "./http";
import { Brand } from "./Brand";
import { hasAgentDraft, onboardingPreset, restoreConfirmedDraft, saveDraftForConfirmation } from "./agentDraft";

type AuthReply = { user?: { id: string; email?:string } | null; message?: string; url?:string; capabilities?:{google:boolean; recovery:boolean; testDemo?:boolean; whatsappSignup?:boolean; whatsappWelcome?:boolean} };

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
  const whatsappSignup = signup && capabilities?.whatsappSignup === true;
  const canUseGoogle = capabilities?.google && !capabilities.whatsappSignup;
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [ready, setReady] = useState(false);
  const [challengeId, setChallengeId] = useState("");
  const [otp, setOtp] = useState("");
  const [signupFinished, setSignupFinished] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const otpRef = useRef<HTMLInputElement>(null);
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
  useEffect(() => {
    if (challengeId) otpRef.current?.focus();
  }, [challengeId]);

  function clearCode() {
    if (challengeId) {
      setChallengeId("");
      setOtp("");
      setNotice("");
    }
  }

  async function requestCode() {
    if (busy || signupFinished || !emailRef.current?.reportValidity() || !phoneRef.current?.reportValidity()) return;
    const phone = canonicalPhone(phoneRef.current.value);
    if (!phone) {
      setError("Enter a 10-digit Indian phone number or include your country code.");
      phoneRef.current.focus();
      return;
    }
    setBusy("signup-code"); setError(""); setNotice("");
    try {
      const reply = await api<{challengeId?:string; message?:string}>("/api/auth/signup-code", {email:emailRef.current.value,phone});
      if (!reply.challengeId) throw new Error("The code request could not be confirmed. Please try again.");
      setChallengeId(reply.challengeId);
      setOtp("");
      setNotice(reply.message || "Check WhatsApp for your six-digit verification code.");
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy("");
    }
  }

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
        setNotice((response.message || "If this email is new, check your inbox to finish creating your account. Already have an account? Sign in instead.")+draftNotice);
        if (kind === "signup" && whatsappSignup) {
          setSignupFinished(true);
          setChallengeId("");
          setOtp("");
        }
        setBusy("");
      }
    } catch (failure) {
      if (kind==="signup" && whatsappSignup && failure instanceof RequestError && failure.status>=500) {
        clearCode();
        setError("We couldn’t finish creating your account. Request a new WhatsApp code and try again.");
      } else setError(messageOf(failure));
      setBusy("");
    }
  }
  function onForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    if (whatsappSignup) {
      if (signupFinished || !challengeId || !/^\d{6}$/.test(otp)) return;
      values.phone = canonicalPhone(String(values.phone ?? "")) ?? "";
      void submit(formMode, {...values, challengeId, otp, whatsappWelcome:values.whatsappWelcome === "yes"});
    } else void submit(formMode, values);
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
          {signup && !signupFinished && <label>Your name<input name="name" autoComplete="name" placeholder="Asha Mehta" maxLength={80} required /></label>}
          {formMode !== "reset" && !signupFinished && <label>Email address<input ref={emailRef} name="email" type="email" autoComplete="email" placeholder="you@company.com" maxLength={254} required disabled={whatsappSignup && !!busy} onChange={clearCode} /></label>}
          {formMode !== "forgot" && !signupFinished && <label>{formMode === "reset" ? "New password" : "Password"}<input name="password" type="password" autoComplete={formMode !== "login" ? "new-password" : "current-password"} minLength={formMode !== "login" ? 8 : 1} maxLength={128} required placeholder={formMode !== "login" ? "At least 8 characters" : "Enter your password"} /></label>}
          {formMode === "login" && capabilities?.recovery && <div><button type="button" className="bd-textlink" onClick={()=>{setError("");setNotice("");setFormMode("forgot");}}>Forgot password?</button></div>}
          {whatsappSignup && !signupFinished && <>
            <label>WhatsApp phone number<input ref={phoneRef} name="phone" type="tel" autoComplete="tel" maxLength={30} placeholder="+91 98765 43210" required disabled={!!busy} aria-describedby="signup-phone-help" onChange={clearCode} /></label>
            <p className="bd-form-note" id="signup-phone-help">Use a number you can access. CallsWins will send a verification code on WhatsApp when you request one.</p>
            <button type="button" className="bd-btn bd-secondary" disabled={!ready || !!busy} onClick={()=>void requestCode()}>
              {busy==="signup-code" && <LoaderCircle className="bd-spin" size={16}/>}
              {challengeId ? "Send a new WhatsApp code" : "Send code on WhatsApp"}
            </button>
            {challengeId && <label>Verification code<input ref={otpRef} name="otp" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required maxLength={6} disabled={!!busy} value={otp} onChange={event=>setOtp(event.target.value.replace(/\D/g,""))} /></label>}
            {capabilities?.whatsappWelcome !== false && <label className="bd-live-confirm"><input type="checkbox" name="whatsappWelcome" value="yes" disabled={!!busy} />Send me an account confirmation on WhatsApp.</label>}
          </>}
          {error && <div className="bd-alert" role="alert">{error}</div>}
          {notice && <div className="bd-notice" role="status">{notice}</div>}
          {!signupFinished && <button className="bd-btn bd-primary full" disabled={!ready || !!busy || (whatsappSignup && (!challengeId || otp.length!==6))}>{busy === formMode ? <LoaderCircle className="bd-spin" size={16}/> : null}{signup ? "Create account" : formMode === "forgot" ? "Send recovery email" : formMode === "reset" ? "Save new password" : "Sign in"}<ArrowRight size={16}/></button>}
        </form>
        {ordinary ? <>{(canUseGoogle || capabilities?.testDemo) && <div className="bd-or"><span>or</span></div>}
        {canUseGoogle && <button className="bd-btn bd-secondary full bd-google" onClick={google} disabled={!ready || !!busy}>Continue with Google</button>}
        {capabilities?.testDemo && <button className="bd-btn bd-secondary full" onClick={() => void submit("demo", {})} disabled={!ready || !!busy}>{busy === "demo" ? <LoaderCircle className="bd-spin" size={15}/> : <Play size={15}/>} Try a demo workspace</button>}
        <p className="bd-auth-switch">{signup ? "Already have an account? " : "New to CallsWins? "}<Link href={(signup ? "/login" : "/signup") + query}>{signup ? "Sign in" : "Create an account"}</Link></p></> : <p className="bd-auth-switch"><button type="button" className="bd-textlink" onClick={()=>{setFormMode("login");setNotice("");setError("");setQuery("");window.history.replaceState(null,"","/login");}}>Return to sign in</button></p>}
      </div>
    </section>
  </main>;
}
