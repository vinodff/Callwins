import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { createWhatsAppDelivery, sendWhatsAppSignupCode, sendWhatsAppSignupWelcome, whatsAppEnabled, whatsAppSignupEnabled } from "../lib-live/whatsapp";

const ownerId="shop-one";
const callId="a9241c47-2785-4d24-aec6-0df9adc7d1c6";
const channelId="e60425ba-44a9-4c05-9d0e-c98bf585e974";
const providerId="dda97ae7-9815-4741-a650-a537f9342b1b";
const phone="+12025550124";
const job={ownerId,callId,phone,consent:true} as const;
const env={
  VOBIZ_WHATSAPP_AUTH_ID:"MA_TEST",VOBIZ_WHATSAPP_AUTH_TOKEN:"test-whatsapp-only",
  CALLSWINS_WHATSAPP_ROUTES:JSON.stringify({[ownerId]:{channelId,templateName:"requested_website_link",languageCode:"en_US",category:"utility"}}),
  CALLSWINS_WHATSAPP_SIGNUP_CHANNEL_ID:channelId,CALLSWINS_WHATSAPP_SIGNUP_LANGUAGE:"en_US",
  CALLSWINS_WHATSAPP_SIGNUP_OTP_TEMPLATE:"verify_signup",CALLSWINS_WHATSAPP_SIGNUP_WELCOME_TEMPLATE:"account_created",
};

test("a call sends one opted-in template to the original E.164 number only",async t=>{
  const db=new DatabaseSync(":memory:");
  t.after(()=>db.close());
  const checks:string[]=[];
  let sends=0;
  const delivery=createWhatsAppDelivery(db,{env,send:async (url,init)=>{
    sends++;
    assert.equal(url,"https://api.vobiz.ai/api/v1/Account/MA_TEST/WhatsApp/Message/");
    assert.equal(new Headers(init?.headers).get("X-Auth-Token"),"test-whatsapp-only");
    assert.equal(init?.redirect,"error");
    assert.deepEqual(JSON.parse(String(init?.body)),{
      channel_id:channelId,to:phone,type:"template",template:{name:"requested_website_link",language:{code:"en_US"},category:"utility"},
    });
    assert.deepEqual(delivery.status(ownerId,callId),{status:"sending"});
    return Response.json({id:providerId,status:"pending"},{status:201});
  }});
  const authorize=(candidate:{ownerId:string;phone:string})=>{checks.push(candidate.ownerId);return candidate.phone===phone;};
  assert(whatsAppEnabled(ownerId,env));
  assert(!whatsAppEnabled("other-shop",env));
  assert.deepEqual(await delivery.deliver(job,()=>false),{status:"blocked"});
  assert.deepEqual(await delivery.deliver({...job,ownerId:"other-shop"},authorize),{status:"unavailable"});
  assert.deepEqual(await delivery.deliver(job,authorize),{status:"accepted",providerId});
  assert.deepEqual(await delivery.deliver(job,authorize),{status:"accepted",providerId});
  assert.deepEqual(await delivery.deliver({...job,phone:"+12025550125"},authorize),{status:"blocked"});
  assert.deepEqual(checks,[ownerId]);
  assert.equal(sends,1);
});

test("an ambiguous or interrupted send cannot be submitted again for the same call",async t=>{
  const db=new DatabaseSync(":memory:");
  t.after(()=>db.close());
  let sends=0;
  const send:typeof fetch=async ()=>{sends++;return new Response(null,{status:503});};
  let delivery=createWhatsAppDelivery(db,{env,send,now:()=>1});
  assert.deepEqual(await delivery.deliver(job,()=>true),{status:"unknown"});
  delivery=createWhatsAppDelivery(db,{env,send,now:()=>9_002});
  assert.deepEqual(await delivery.deliver(job,()=>true),{status:"unknown"});
  assert.equal(sends,1);
  const interrupted="unknown-after-restart";
  db.prepare("INSERT INTO whatsapp_delivery VALUES (?,?,?,?,NULL,?)").run(ownerId,interrupted,phone,"sending",1);
  assert.deepEqual(delivery.status(ownerId,interrupted),{status:"unknown"});
  assert.deepEqual(await delivery.deliver({...job,callId:interrupted},()=>true),{status:"unknown"});
  assert.equal(sends,1);
});

test("parallel ticks claim a call only once even if the authorization checks overlap",async t=>{
  const db=new DatabaseSync(":memory:");
  t.after(()=>db.close());
  let release:()=>void = ()=>{};
  const gate=new Promise<void>(resolve=>{release=resolve;});
  let calls=0;
  const delivery=createWhatsAppDelivery(db,{env,send:async ()=>{
    calls++;
    await gate;
    return Response.json({id:providerId,status:"pending"},{status:201});
  }});
  const first=delivery.deliver(job,()=>true);
  const second=delivery.deliver(job,()=>true);
  assert.deepEqual(await second,{status:"sending"});
  release();
  assert.deepEqual(await first,{status:"accepted",providerId});
  assert.equal(calls,1);
});

test("signup code uses the approved authentication template with the same code in its body and Copy code button",async ()=>{
  const requests:unknown[]=[];
  const send:typeof fetch=async (_url,init)=>{
    requests.push(JSON.parse(String(init?.body)));
    return Response.json({id:providerId,status:"pending"},{status:201});
  };
  assert(whatsAppSignupEnabled(env));
  assert(!whatsAppSignupEnabled({...env,VOBIZ_WHATSAPP_AUTH_TOKEN:""}));
  assert.deepEqual(await sendWhatsAppSignupCode(phone,"1024",{env,send}),{status:"unavailable"});
  assert.deepEqual(await sendWhatsAppSignupCode(phone,"012345",{env,send}),{status:"accepted",providerId});
  assert.deepEqual(await sendWhatsAppSignupWelcome(phone,{env,send}),{status:"accepted",providerId});
  assert.deepEqual(requests,[
    {channel_id:channelId,to:phone,type:"template",template:{
      name:"verify_signup",language:{code:"en_US"},category:"authentication",components:[
        {type:"body",parameters:[{type:"text",text:"012345"}]},
        {type:"button",sub_type:"url",index:"0",parameters:[{type:"text",text:"012345"}]},
      ],
    }},
    {channel_id:channelId,to:phone,type:"template",template:{name:"account_created",language:{code:"en_US"},category:"utility"}},
  ]);
});
