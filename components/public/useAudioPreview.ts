"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export function useAudioPreview() {
  const [playing, setPlaying] = useState("");
  const [loading, setLoading] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState("");
  const current = useRef<HTMLAudioElement | null>(null);
  const stop = useCallback(() => {
    if (current.current) {
      current.current.onended = null;
      current.current.onerror = null;
      current.current.ontimeupdate = null;
      current.current.pause();
      current.current = null;
    }
    setPlaying(""); setLoading(""); setElapsed(0);
  }, []);
  useEffect(() => {
    window.addEventListener("taalpost-preview", stop);
    return () => {window.removeEventListener("taalpost-preview", stop); current.current?.pause(); current.current = null;};
  }, [stop]);
  async function play(id: string, locale: string) {
    const same = id === playing || id === loading;
    window.dispatchEvent(new Event("taalpost-preview"));
    setError("");
    if (same) return;
    const player = new Audio("/samples/" + id + "-" + locale.split("-")[0] + ".mp3");
    current.current = player;
    setLoading(id);
    player.onended = () => { if (current.current === player) stop(); };
    player.ontimeupdate = () => { if (current.current === player) setElapsed(player.currentTime); };
    const failed = () => { if (current.current === player) { stop(); setError("This recording could not play. Try again or read its transcript."); } };
    player.onerror = failed;
    try { await player.play(); if (current.current === player) {setLoading(""); setPlaying(id);} }
    catch { failed(); }
  }
  return { playing, loading, elapsed, error, stop, play };
}
