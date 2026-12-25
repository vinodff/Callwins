"use client";

import { useEffect, useRef, useState, type FormEvent, type Ref } from "react";
import { ArrowUpRight, Plus } from "lucide-react";
import { api, messageOf } from "./http";
import { Button } from "./ui";

type CallerIds = {callerIds:string[]; defaultCallerId?:string; notice?:string};
type RecipientResult = {numbers:string[]; phone:string};

export function useCallerIds() {
  const [data,setData] = useState<CallerIds>();
  const [error,setError] = useState("");
  const [loading,setLoading] = useState(true);
  const [attempt,setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    void api<CallerIds>("/api/live/caller-ids")
      .then(result => { if (current) setData(result); })
      .catch(error => { if (current) setError(messageOf(error)); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  },[attempt]);
  function refresh() {
    setError("");
    setData(undefined);
    setLoading(true);
    setAttempt(previous => previous + 1);
  }
  return { data, error, loading, refresh };
}

export function AddRecipient({onAdded,disabled=false,close,inputRef,onBusyChange}: {
  onAdded:(result:RecipientResult)=>void;
  disabled?:boolean;
  close?:()=>void;
  inputRef?:Ref<HTMLInputElement>;
  onBusyChange?:(busy:boolean)=>void;
}) {
  const [phone,setPhone] = useState("");
  const [confirmed,setConfirmed] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const pending = useRef(false);
  async function add(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current || disabled || !confirmed || !phone.trim()) return;
    pending.current = true;
    setBusy(true);
    onBusyChange?.(true);
    setError("");
    try {
      const result = await api<RecipientResult>("/api/live/recipients",{action:"add",phone,confirmed});
      setPhone("");
      setConfirmed(false);
      onAdded(result);
    } catch (error) {
      setError(messageOf(error));
    } finally {
      pending.current = false;
      setBusy(false);
      onBusyChange?.(false);
    }
  }
  return <form className="bd-form" onSubmit={add}>
    <label>Indian phone number<input ref={inputRef} name="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="10 digits or +91" maxLength={25} required disabled={disabled || busy} value={phone} onChange={event=>{setPhone(event.target.value);setConfirmed(false);}}/></label>
    <label className="bd-live-confirm"><input type="checkbox" required checked={confirmed} disabled={disabled || busy} onChange={event=>setConfirmed(event.target.checked)}/><span>I have permission to call this number for testing.</span></label>
    {error && <p className="bd-alert" role="alert">{error}</p>}
    <div className="bd-actions">
      {close && <Button secondary disabled={busy} onClick={close}>Back</Button>}
      <Button type="submit" busy={busy} disabled={disabled || !confirmed || !phone.trim()}><Plus size={15} aria-hidden="true"/>Add test recipient</Button>
    </div>
  </form>;
}

export function PhoneNumbers({numbers,onNumbersChange,fixedRecipient}:{fixedRecipient?:boolean; numbers:string[]; onNumbersChange:(numbers:string[])=>void}) {
  const callers = useCallerIds();
  const [notice,setNotice] = useState("");
  const [error,setError] = useState("");
  const [removing,setRemoving] = useState("");
  const [adding,setAdding] = useState(false);
  const removingNow = useRef(false);
  const input = useRef<HTMLInputElement>(null);

  async function remove(phone:string) {
    if (removingNow.current || adding) return;
    removingNow.current = true;
    setRemoving(phone);
    setNotice("");
    setError("");
    try {
      const result = await api<RecipientResult>("/api/live/recipients",{action:"remove",phone});
      onNumbersChange(result.numbers);
      setNotice("Removed " + result.phone + ".");
      requestAnimationFrame(()=>input.current?.focus());
    } catch (error) {
      setError(messageOf(error));
    } finally {
      removingNow.current = false;
      setRemoving("");
    }
  }

  return <div id="phone-numbers" className="bd-number-grid">
    <section className="bd-box bd-padded" aria-label="Live test recipients">
      <h2>Live test recipients</h2>
      {fixedRecipient ? <p className="bd-form-note">Your administrator has set the approved number for this pilot.</p> : <>
      <p className="bd-form-note">Add Indian numbers that have agreed to receive live test calls.</p>
      <AddRecipient inputRef={input} disabled={!!removing} onBusyChange={setAdding} onAdded={({numbers,phone})=>{
        onNumbersChange(numbers);
        setError("");
        setNotice("Approved " + phone + " for live test calls.");
      }}/>
      </>}
      {error && <p className="bd-alert" role="alert">{error}</p>}
      <p className="bd-number-feedback" role="status">{notice}</p>
      {numbers.length ? <ul className="bd-number-list">
        {numbers.map(phone=><li key={phone}>
          <strong>{phone}</strong>
          {!fixedRecipient && <button className="bd-btn bd-secondary" type="button" aria-label={"Remove " + phone} disabled={!!removing || adding} onClick={()=>void remove(phone)}>{removing===phone ? "Removing…" : "Remove"}</button>}
        </li>)}
      </ul> : <p className="bd-form-note">No live test recipients yet.</p>}
    </section>
    <section className="bd-box bd-padded" aria-label="Business caller IDs">
      <h2>Business caller IDs</h2>
      <p className="bd-form-note">This is the number a recipient sees when CallWins calls.</p>
      {callers.loading && <p className="bd-form-note" role="status">Checking Vobiz numbers…</p>}
      {callers.error && <p className="bd-alert" role="alert">{callers.error}</p>}
      {!!callers.data?.callerIds.length && <ul className="bd-number-list">{callers.data.callerIds.map(phone=><li key={phone}>
        <strong>{phone}</strong>{phone===callers.data?.defaultCallerId && <span className="bd-pill">Default</span>}
      </li>)}</ul>}
      {callers.data?.notice && <p className="bd-form-note" role="status">{callers.data.notice}</p>}
      {callers.data && !callers.data.callerIds.length && !callers.data.notice && <p className="bd-form-note">No business caller IDs found.</p>}
      <div className="bd-number-actions">
        <Button secondary busy={callers.loading} onClick={callers.refresh}>Refresh caller IDs</Button>
        <a className="bd-textlink" href="https://console.vobiz.ai/" target="_blank" rel="noreferrer">Manage numbers in Vobiz <ArrowUpRight size={14} aria-hidden="true"/></a>
      </div>
    </section>
  </div>;
}
