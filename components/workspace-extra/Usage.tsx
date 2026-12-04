"use client";
import { useEffect, useRef, useState } from "react";
import { Coins, Phone, Radio, WalletCards } from "lucide-react";
import { api, messageOf } from "@/components/workspace/http";
import { liveStatusLabel } from "@/components/workspace/LiveCalls";
import { Button, Heading, InlineLink, timeStamp, type PanelProps } from "@/components/workspace/ui";
import type { LiveUsageDays, LiveUsageReport } from "@/lib-live/usage";
import { useSandbox } from "./useSandbox";
import "./extra.css";

const formatted = new Intl.NumberFormat("en-IN", {maximumFractionDigits:2});
const credits = (value:number) => formatted.format(value);
const calendarDate = new Intl.DateTimeFormat("en-IN", {timeZone:"UTC", day:"numeric",month:"short",year:"numeric"});
const reviewLabels = {interested:"Interested",callback:"Call back",declined:"Declined",unclear:"Unclear"};

function callTime(seconds:number) {
  return `${credits(Math.floor(seconds/60))} min ${seconds%60} sec`;
}

function charge(amountMinor:number, currency:string) {
  return new Intl.NumberFormat("en-IN",{style:"currency",currency,minimumFractionDigits:2,maximumFractionDigits:2}).format(amountMinor/100);
}

function LiveUsage() {
  const [days,setDays]=useState<LiveUsageDays>(30);
  const [refresh,setRefresh]=useState(0);
  const [report,setReport]=useState<LiveUsageReport|null>(null);
  const [error,setError]=useState("");
  const [loading,setLoading]=useState(true);
  useEffect(()=>{
    let current=true;
    void api<LiveUsageReport>(`/api/live/usage?days=${days}`)
      .then(result=>{if(current) setReport(result);})
      .catch(error=>{if(current) setError(messageOf(error));})
      .finally(()=>{if(current) setLoading(false);});
    return ()=>{current=false;};
  },[days,refresh]);
  function reload(nextDays=days) {
    setError("");
    setReport(null);
    setLoading(true);
    setDays(nextDays);
    setRefresh(value=>value+1);
  }
  const coverage=report?.totals.coverage;
  const daily=report?.daily.filter(day=>day.calls>0) || [];
  return <section className="bd-box bd-padded tx-live-report" aria-labelledby="live-usage-heading">
    <div className="tx-report-header">
      <div><h2 id="live-usage-heading">Live calling usage</h2><p className="bd-muted">Activity from real calls saved in this workspace.</p></div>
      <div className="tx-report-controls">
        <label>Report period<select value={days} onChange={event=>reload(Number(event.currentTarget.value) as LiveUsageDays)}>
          <option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option>
        </select></label>
        <Button secondary busy={loading} onClick={()=>reload()}>Refresh usage</Button>
      </div>
    </div>
    {loading && <p role="status" className="bd-muted">Loading live usage…</p>}
    {error && <p role="alert" className="bd-alert">{error}</p>}
    {report && <>
      <p className="bd-muted tx-report-dates"><time dateTime={report.startDate}>{calendarDate.format(new Date(report.startDate))}</time> – <time dateTime={report.endDate}>{calendarDate.format(new Date(report.endDate))}</time> · India time</p>
      {report.totals.calls===0 ? <p>No live call activity in this period. <InlineLink href="/workspace/agents">Open voice agents</InlineLink></p> : <>
        <dl className="tx-metrics tx-report-metrics">
          <div className="tx-tile"><dt>Call requests</dt><dd><strong>{credits(report.totals.calls)}</strong></dd></div>
          <div className="tx-tile"><dt>Completed calls</dt><dd><strong>{credits(report.totals.completed)}</strong></dd></div>
          <div className="tx-tile"><dt>Connected talk time</dt><dd><strong>{callTime(report.totals.connectedSeconds)}</strong></dd></div>
        </dl>
        <div className="tx-report-block">
          <h3>Carrier charges</h3>
          {report.carrierCharges.length>0 && <ul className="tx-report-charges">{report.carrierCharges.map(({currency,amountMinor})=><li key={currency}><strong>{charge(amountMinor,currency)}</strong> <span>{currency}</span></li>)}</ul>}
          <p className="bd-muted">{coverage && coverage.reported>0
            ? `Vobiz reported voice and streaming charges for ${credits(coverage.reported)} of ${credits(coverage.eligible)} eligible calls.`
            : "Vobiz voice and streaming charges are unavailable for this period."}</p>
          {coverage && coverage.reported<coverage.eligible && <p><InlineLink href="/workspace/calls">Open Conversations</InlineLink> and refresh carrier status on a completed call to pull its charge.</p>}
        </div>
        <div className="tx-columns tx-report-block">
          <div><h3>Call status</h3><ul className="tx-report-counts">{report.statuses.map(({status,count})=><li key={status}><span>{liveStatusLabel[status]}</span><strong>{credits(count)}</strong></li>)}</ul></div>
          <div><h3>Caller outcomes</h3><p className="bd-muted">From AI call notes.</p>{report.outcomes.length
            ? <ul className="tx-report-counts">{report.outcomes.map(({outcome,count})=><li key={outcome}><span>{reviewLabels[outcome]}</span><strong>{credits(count)}</strong></li>)}</ul>
            : <p className="bd-muted">Generate AI call notes in Conversations to see outcomes here.</p>}</div>
        </div>
        <details className="tx-report-block tx-report-details"><summary>Usage by agent</summary>
          <table className="tx-report-table"><thead><tr><th scope="col">Agent</th><th scope="col">Requests</th><th scope="col">Completed</th><th scope="col">Connected time</th></tr></thead>
            <tbody>{report.agents.map(row=><tr key={row.agentId}><th scope="row">{row.agentName}</th><td>{credits(row.calls)}</td><td>{credits(row.completed)}</td><td>{callTime(row.connectedSeconds)}</td></tr>)}</tbody>
          </table>
        </details>
        <details className="tx-report-block tx-report-details"><summary>Daily activity</summary>
          <table className="tx-report-table"><thead><tr><th scope="col">Date</th><th scope="col">Requests</th><th scope="col">Completed</th><th scope="col">Connected time</th></tr></thead>
            <tbody>{daily.map(row=><tr key={row.date}><th scope="row"><time dateTime={row.date}>{calendarDate.format(new Date(row.date))}</time></th><td>{credits(row.calls)}</td><td>{credits(row.completed)}</td><td>{callTime(row.connectedSeconds)}</td></tr>)}</tbody>
          </table>
        </details>
      </>}
    </>}
  </section>;
}

export function Usage({data}:PanelProps) {
  const {state,error,feedback,busy,load,save}=useSandbox();
  const retry=useRef({id:"",amount:0});
  const seconds=data.calls.reduce((sum, call)=>sum+call.duration,0);
  const rate=state?.tier === "Premium" ? 6.8 : 5;
  const spent=Math.round(seconds*rate/60*100)/100;
  const total=50+(state?.topups.reduce((sum,e)=>sum+e.amount,0) || 0);
  return <><Heading title="Billing & usage" detail="See live calling activity and model your budget."/>
    <LiveUsage/>
    <div className="tx-preview-heading"><h2>Billing preview</h2><p className="bd-muted">Estimate spending on simulated calls with test credits.</p></div>
    <div className="tx-status">
      {error && <p role="alert">{error} <button className="bd-textlink" onClick={()=>void load()}>Reload details</button></p>}
      {feedback && <p role="status">{feedback}</p>}
      {!state && !error && <p role="status">Loading billing preview…</p>}
    </div>
    {state && <>
      <div className="tx-metrics">
        <article className="bd-box tx-tile"><WalletCards/><span>Projected balance</span><strong>{credits(total-spent)} credits</strong></article>
        <article className="bd-box tx-tile"><Phone/><span>Connected time</span><strong>{credits(seconds/60)} min</strong></article>
        <article className="bd-box tx-tile"><Radio/><span>Number & channel estimate</span><strong>₹{credits(state.channels*649)}/mo</strong></article>
      </div>
      <div className="tx-columns">
        <section className="bd-box bd-padded"><h2>Add test credits</h2><p className="bd-muted">This updates the test wallet. It creates no charge.</p>
        <form className="bd-form" onSubmit={async e=>{
          e.preventDefault();
          const amount=Number(new FormData(e.currentTarget).get("amount"));
          if(retry.current.amount!==amount || !retry.current.id) retry.current={id:crypto.randomUUID(),amount};
          if(await save({action:"topup",...retry.current},"Test credits added.")) retry.current={id:"",amount:0};
        }}><label>Credits<input name="amount" type="number" min={10} max={10000} step={1} defaultValue={100} required/></label>
        <div><Button busy={busy} type="submit"><Coins size={16}/>Add credits</Button></div></form></section>
        <section className="bd-box bd-padded"><h2>Rate and capacity model</h2><p className="bd-muted">Your selected tier is applied to all simulated talk time on this page.</p>
        <form className="bd-form" onSubmit={async e=>{
          e.preventDefault();
          const form=new FormData(e.currentTarget);
          await save({action:"rate",tier:form.get("tier"),channels:Number(form.get("channels"))},"Rate model saved.");
        }}><div className="bd-grid2"><label>Voice tier<select name="tier" defaultValue={state.tier}><option>Standard</option><option>Premium</option></select></label><label>Channels<input name="channels" type="number" min={1} max={25} defaultValue={state.channels} required/></label></div>
        <div><Button busy={busy} type="submit">Save rate model</Button></div></form></section>
      </div>
      <section className="bd-box bd-padded tx-entries"><h2>Credit activity</h2>
        {[...state.topups].reverse().map(entry=><div key={entry.id}><span>Test top-up <small>{timeStamp(entry.date)}</small></span><strong>+{credits(entry.amount)} credits</strong></div>)}
        <div><span>Opening test credits</span><strong>+50 credits</strong></div>
        <div><span>Estimated talk time at ₹{rate}/min</span><strong>{credits(spent)} credits used</strong></div>
      </section>
    </>}
  </>;
}
