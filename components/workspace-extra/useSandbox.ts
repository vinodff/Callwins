"use client";
import { useCallback, useEffect, useState } from "react";
import type { Sandbox } from "@/lib-extra/sandbox";
import { api, messageOf } from "@/components/workspace/http";

export function useSandbox() {
  const [state,setState]=useState<Sandbox|null>(null);
  const [error,setError]=useState("");
  const [feedback,setFeedback]=useState("");
  const [busy,setBusy]=useState(false);
  const load=useCallback(async () => {
    setError("");
    try { setState(await api<Sandbox>("/api/sandbox")); }
    catch(error) { setError(messageOf(error)); }
  },[]);
  useEffect(()=>{void load();},[load]);
  async function save(action:Record<string,unknown>, success:string) {
    if(busy) return false;
    setBusy(true); setError(""); setFeedback("");
    try { setState(await api<Sandbox>("/api/sandbox",action)); setFeedback(success); return true; }
    catch(error) {setError(messageOf(error));return false;}
    finally {setBusy(false);}
  }
  return {state,error,feedback,busy,load,save};
}
