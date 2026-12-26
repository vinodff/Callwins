"use client";
import { useEffect, useState } from "react";
import { MessageCircle } from "lucide-react";
import { Button, timeStamp } from "../workspace/ui";
import { api, messageOf } from "../workspace/http";

type Connection = {
  connected:boolean; website?:string; link?:string; issue?:string; sender?:string;
  pilot?:{sender:string;recipient:string;website:string};
  latest?:{status:string;consent_at:string;messages?:{status:string;body:string;created_at:string;wa_delivered_at?:string;wa_read_at?:string}};
};
const endpoint="/api/live/convowins?pilot=1";

export function ConvoWinsPanel() {
  const [info,setInfo]=useState<Connection>();
  const [busy,setBusy]=useState(true);
  const [error,setError]=useState("");
  const [website,setWebsite]=useState("");
  useEffect(()=>{
    let active=true;
    void api<Connection>(endpoint).then(value=>{if(active)setInfo(value);})
      .catch(e=>{if(active)setError(messageOf(e));}).finally(()=>{if(active)setBusy(false);});
    return ()=>{active=false;};
  },[]);
  async function change(action?:"connect"|"disconnect") {
    setBusy(true);setError("");
    try {
      if (action) await api<Connection>(endpoint,{action,website,link:info?.link});
      setInfo(await api<Connection>(endpoint));
    } catch(e) {setInfo(undefined);setError(messageOf(e));}
    finally {setBusy(false);}
  }
  const latest=info?.latest;
  const message=latest?.messages;
  return <section className="bd-box bd-padded" aria-label="WhatsApp via ConvoWins">
    <h2><MessageCircle size={18}/> WhatsApp via ConvoWins</h2>
    <p className="bd-muted">With the caller’s permission, your agent can send one WhatsApp message to the number you called. It includes your website and the product details they asked for. Prices awaiting review stay out of the message.</p>
    <div role="status">
      {busy && !info && "Checking your verified email…"}
      {info?.pilot && <p><strong>Connected for test calls</strong> · WhatsApp ending {info.pilot.sender} to the approved number ending {info.pilot.recipient}. Only the designated agent can send {info.pilot.website} on this route. Campaigns are excluded.</p>}
      {info?.issue && <p>{info.pilot ? "Workspace-wide WhatsApp is not connected." : info.issue}</p>}
      {info?.sender && <p><strong>{info.connected ? "Connected" : "Ready to connect"}</strong> · WhatsApp ending {info.sender}</p>}
      {info?.website && <p style={{overflowWrap:"anywhere"}}>{info.website}</p>}
      {error && <p role="alert">{error}</p>}
    </div>
    {info?.sender && !info.website && !info.link && <div className="bd-form"><label>Website to send<input type="url" value={website} onChange={e=>setWebsite(e.target.value)} placeholder="https://yourbusiness.com"/></label></div>}
    <p className="bd-form-note">Outside the 24-hour WhatsApp reply window, approve the utility templates in each call language. Use <code>callwins_requested_details</code> for product details and <code>callwins_website_link</code> for a link alone.</p>
    {latest && <details><summary>Last request · {message?.status || latest.status} · {timeStamp(latest.consent_at)}</summary>
      {message && <><p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{message.body}</p>
        <p>Accepted {timeStamp(message.created_at)}{message.wa_delivered_at && " · Delivered "+timeStamp(message.wa_delivered_at)}{message.wa_read_at && " · Read "+timeStamp(message.wa_read_at)}</p></>}
      {!message?.wa_delivered_at && !message?.wa_read_at && <p>Delivery is unconfirmed. Check the ConvoWins inbox before following up.</p>}
    </details>}
    <div className="tx-actions">
      {info?.link ? <Button secondary busy={busy} onClick={()=>void change("disconnect")}>Disconnect ConvoWins</Button> :
        info?.sender && <Button busy={busy} disabled={!info.website && !website.trim()} onClick={()=>void change("connect")}>Connect ConvoWins</Button>}
      <Button secondary disabled={busy} onClick={()=>void change()}>Refresh status</Button>
      <a href="https://www.convowins.live/app/inbox" target="_blank" rel="noopener noreferrer">Open inbox</a>
    </div>
  </section>;
}
