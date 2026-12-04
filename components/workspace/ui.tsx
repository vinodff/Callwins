"use client";
import { createContext, useContext, useEffect, useId, useRef, type ReactNode } from "react";
import { ArrowUpRight, Inbox, LoaderCircle, X } from "lucide-react";
import Link from "next/link";
import type { Command, Outcome, Workspace } from "../../lib/types";

export type Dispatch = (command: Command, success?: string) => Promise<boolean>;
export type PanelProps = { data: Workspace; mutate: Dispatch; busy: boolean };
export const Feedback = createContext("");
export const outcomeLabel: Record<Outcome, string> = { interested: "Interested", callback: "Call back", declined: "Declined", "no-answer": "No answer" };
export const timeStamp = (value: string) => new Intl.DateTimeFormat("en-IN", {day: "numeric", month: "short", hour: "2-digit", minute: "2-digit"}).format(new Date(value));
export const duration = (value: number) => Math.floor(value / 60) + ":" + String(value % 60).padStart(2,"0");
export function Button({ children, busy = false, secondary = false, disabled = false, onClick, type = "button" }: { children: ReactNode; busy?: boolean; secondary?: boolean; disabled?: boolean; onClick?: () => void; type?: "button" | "submit" }) {
  return <button type={type} className={"bd-btn " + (secondary ? "bd-secondary" : "bd-primary")} disabled={disabled || busy} onClick={onClick}>{busy && <LoaderCircle className="bd-spin" size={15}/>} {children}</button>;
}
export function Empty({ title, detail, action }: { title: string; detail: string; action?: ReactNode }) {
  return <div className="bd-empty"><div className="bd-empty-icon"><Inbox size={23}/></div><h3>{title}</h3><p>{detail}</p>{action}</div>;
}
export function Heading({ title, detail, children }: { title: string; detail: string; children?: ReactNode }) {
  return <header className="bd-heading"><div><h1>{title}</h1><p>{detail}</p></div>{children && <div className="bd-heading-actions">{children}</div>}</header>;
}
export function Modal({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const label = useId();
  const error = useContext(Feedback);
  useEffect(() => {
    const node = ref.current; node?.showModal();
    const old = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = old; node?.close(); };
  }, []);
  return <dialog ref={ref} className="bd-modal bd-root" aria-labelledby={label} onCancel={event => { event.preventDefault(); close(); }} onClick={event => { if (event.target === event.currentTarget) { const r = event.currentTarget.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) close(); } }}>
    <div className="bd-modal-heading"><h2 id={label}>{title}</h2><button type="button" className="bd-icon" onClick={close} aria-label="Close dialog"><X size={18}/></button></div>{error && <div className="bd-alert" role="alert">{error}</div>}{children}
  </dialog>;
}
export function InlineLink({ href, children }: { href: string; children: ReactNode }) {
  return <Link className="bd-textlink" href={href}>{children} <ArrowUpRight size={15}/></Link>;
}
export function downloadCsv(filename: string, rows: (string | number)[][]) {
  const text = rows.map(row => row.map(val => {
    const cell = String(val);
    const safeCell = /^[\s]*[=+@-]/.test(cell) ? "'" + cell : cell;
    return '"' + safeCell.replaceAll('"', '""') + '"';
  }).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\uFEFF", text], {type:"text/csv;charset=utf-8"}));
  const anchor = document.createElement("a"); anchor.href = url; anchor.download = filename; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
