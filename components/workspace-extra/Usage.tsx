"use client";
import { useRef } from "react";
import { Coins, Phone, Radio, WalletCards } from "lucide-react";
import { Button, Heading, timeStamp, type PanelProps } from "@/components/workspace/ui";
import { useSandbox } from "./useSandbox";
import "./extra.css";

const formatted = new Intl.NumberFormat("en-IN", {maximumFractionDigits:2});
const credits = (value:number) => formatted.format(value);

export function Usage({data}:PanelProps) {
  const {state,error,feedback,busy,load,save}=useSandbox();
  const retry=useRef({id:"",amount:0});
  const seconds=data.calls.reduce((sum, call)=>sum+call.duration,0);
  const rate=state?.tier === "Premium" ? 6.8 : 5;
  const spent=Math.round(seconds*rate/60*100)/100;
  const total=50+(state?.topups.reduce((sum,e)=>sum+e.amount,0) || 0);
  return <><Heading title="Billing & usage" detail="Model calling costs and channel capacity using test credits."/>
    <div className="tx-status">
      {error && <p role="alert">{error} <button className="bd-textlink" onClick={()=>void load()}>Reload details</button></p>}
      {feedback && <p role="status">{feedback}</p>}
      {!state && !error && <p role="status">Loading billing and usage…</p>}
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
