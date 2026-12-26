import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { POST } from "../app/api/live/actions/route";
import { emptyWorkspace } from "../lib/domain";
import type { ProductFacts } from "../lib/product-facts";
import { signAction } from "../lib-live/action-tokens";
import { requireConvoWins, requestedDetails } from "../lib-live/convowins";
import { createCallFollowupDialogue, type CallFollowupRequest } from "../lib-live/call-followup";
import { emptyKnowledge } from "../lib-live/knowledge-policy";

test("bridge uses a verified owner and pins the website even if the connection changes",async t=>{
  const owner=randomUUID(), link=randomUUID(), secret="t".repeat(64);
  const website="https://example.com/";
  const config={SUPABASE_URL:"https://example.invalid",SUPABASE_SECRET_KEY:"sb_secret_test",TAALPOST_CALL_ACTIONS_URL:"https://example.invalid",CONVOWINS_CALL_KEY:secret};
  const before={...process.env};
  Object.assign(process.env,config);
  t.after(()=>{for (const k of Object.keys(config)) {if (before[k]===undefined) delete process.env[k];else process.env[k]=before[k];}});
  t.mock.method(globalThis,"fetch",async(url:string,init:RequestInit)=>{
    if (url.endsWith("/users/"+owner)) return Response.json({id:owner,email:"Owner@example.com",email_confirmed_at:new Date().toISOString()});
    assert.equal(new Headers(init.headers).get("x-callwins-signature"),createHmac("sha256",secret).update(String(init.body)).digest("hex"));
    const body=JSON.parse(String(init.body));
    assert.equal(body.email,"owner@example.com");
    assert.equal(body.action,"status");
    assert.equal(body.owner,owner);
    return Response.json({connected:true,link,website});
  });
  assert.equal(await requireConvoWins(owner,website),link);
  await assert.rejects(requireConvoWins(owner,"https://other.example.com/"));
});

test("Telugu request requires a heard question and affirmative answer",async()=>{
  let sends=0;
  const dialogue=createCallFollowupDialogue("Telugu",{token:"token",whatsapp:true,visits:false},async()=>{sends++;return {status:"accepted"};})!;
  const turn=async(text:string)=>dialogue(text,new AbortController().signal);
  const ask="వాట్సాప్ లో లింక్ పంపండి";
  await turn(ask);
  await turn("అవును");
  (await turn(ask))!.heard!();
  await turn("వద్దు");
  assert.equal(sends,0);
  (await turn(ask))!.heard!();
  await turn("అవును");
  await turn(ask);
  assert.equal(sends,1);
});

test("a longer Telugu question about the same number prompts but never counts as consent",async()=>{
  let sends=0;
  const dialogue=createCallFollowupDialogue("Telugu",{token:"token",whatsapp:true,visits:false},async()=>{sends++;return {status:"accepted"};})!;
  const turn=async(text:string)=>dialogue(text,new AbortController().signal);
  const ask="వినిపిస్తుందండి, నాకు ఒకసారి మీ వెబ్సైట్ చెప్పారు కదా, ఆ వెబ్సైట్ డీటెయిల్స్ వాట్సాప్లో పెట్టగలరా ఈ నెంబర్కి?";
  const offer=await turn(ask);
  assert.match(offer!.text,/ఈ నంబర్/u);
  offer!.heard!();
  const second=await turn(ask);
  assert.equal(sends,0);
  second!.heard!();
  await turn("అవునండి, ఈ నెంబర్కే పెట్టండి");
  assert.equal(sends,1);
});

const product:ProductFacts={
  name:"ఇంటర్వ్యూ విన్",language:"Telugu",
  answers:{overview:"మీ రెజ్యూమే బట్టి ఇంటర్వ్యూలో ఆన్సర్ ఎలా చెప్పొచ్చో ఈ టూల్ చూపిస్తుంది.",
    windows:"విండోస్‌లో డౌన్‌లోడ్ చేసిన ఫైల్ ఓపెన్ చేయండి.",pricing:"60 మినిట్స్‌కి 499 రూపాయలు.",
    mac:"Open the downloaded Mac app.",website:"ఇంటర్వ్యూ విన్ డాట్ లైవ్."},
};

test("personalized details use approved facts and never introduce another URL, markup or unverified amount",()=>{
  const polluted={...product,answers:{...product.answers,features:"Add ₹199.",mac:"Visit bad.example/path",support:"{{1}}"}};
  const blocked=requestedDetails({product:polluted,blocked:["pricing"]},["features","mac","support"],"Telugu");
  assert.equal(blocked.details,product.answers.overview);
  const open=requestedDetails({product,blocked:[]},["windows","pricing"],"Telugu");
  assert.equal(open.details,product.answers.windows+" "+product.answers.pricing);
  assert.equal(open.priceWithheld,false);
  const closed=requestedDetails({product,blocked:["pricing"]},["windows","pricing"],"Telugu");
  assert.equal(closed.priceWithheld,true);
  assert.ok(closed.details.includes(product.answers.windows!));
  assert.match(closed.details,/టీమ్/u);
  assert.doesNotMatch(closed.details,/499|రూపాయలు/u);
  assert.equal(requestedDetails({product,blocked:[]},["website"],"Telugu").details,"");
});

test("replay the call through the signed action route with a pending price and a duplicate request",async t=>{
  const owner=randomUUID(),agentId=randomUUID(),id=randomUUID(),convoLink=randomUUID(),phone="+919000000001";
  const email="owner@example.invalid",expires=Date.now()+60_000,createdAt=new Date().toISOString();
  const config={SUPABASE_URL:"https://example.invalid",SUPABASE_SECRET_KEY:"sb_secret_fixture",SUPABASE_PUBLISHABLE_KEY:"test",
    TAALPOST_CALL_ACTIONS_URL:"https://example.invalid",CONVOWINS_CALL_KEY:"m".repeat(64),
    TAALPOST_TELEPHONY_TOKEN:"a".repeat(64),CALLWINS_KNOWLEDGE_ENABLED:"true"};
  const before={...process.env};
  Object.assign(process.env,config);
  t.after(()=>{for (const k of Object.keys(config)) {if (before[k]===undefined) delete process.env[k];else process.env[k]=before[k];}});
  const state=emptyWorkspace({id:owner,name:"Owner",email});
  const followup={whatsapp:true,visits:false,convoLink,expires};
  state.agents.push({id:agentId,name:"mera",brief:"Product help",voice:"Mira",language:"Telugu",createdAt,product});
  state.liveCalls=[{id,agentId,language:"Telugu",agentName:"mera",name:"Private name",phone,product,brief:"Product help",
    followup,status:"connected",createdAt,duration:0,transcript:[],dispatchAttempt:"test",dispatchLeaseUntil:0}];
  const knowledge={...emptyKnowledge(),revision:1,pending:{pricing:{before:["499"],after:["599"]}}};
  const bridge:Record<string,unknown>[]=[];
  let abortDuringVerification:AbortController|undefined;
  const steps:string[]=[];
  t.mock.method(globalThis,"fetch",async(url:string,init:RequestInit)=>{
    if (url.includes("/rest/v1/workspaces?")) {steps.push("call");return Response.json([{data:state,revision:1}]);}
    if (url.includes("/rest/v1/callwins_knowledge?")) {
      steps.push("approval");
      assert.ok(url.includes("owner=eq."+owner) && url.includes("agent=eq."+agentId));
      return Response.json([{owner,agent:agentId,data:knowledge,revision:1}]);
    }
    if (url.endsWith("/users/"+owner)) {
      steps.push("owner");
      abortDuringVerification?.abort();
      return Response.json({id:owner,email,email_confirmed_at:createdAt});
    }
    assert.ok(url.endsWith("/functions/v1/callwins"));
    steps.push("dispatch");
    assert.equal(new Headers(init.headers).get("x-callwins-signature"),createHmac("sha256",config.CONVOWINS_CALL_KEY).update(String(init.body)).digest("hex"));
    bridge.push(JSON.parse(String(init.body)));
    return Response.json({status:"accepted"});
  });
  const token=signAction("call-action",{...followup,owner,call:id,agentId,phone,project:null});
  const send=async (request:Partial<CallFollowupRequest>)=>POST(new NextRequest("http://localhost/api/live/actions",{
    signal:abortDuringVerification?.signal,
    method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+config.TAALPOST_TELEPHONY_TOKEN},
    body:JSON.stringify({...request,phone:"+919000000099",website:"https://wrong.example/",details:"Wrong price: ₹800"}),
  }));
  const contact=(text:string)=>({speaker:"Contact",text});
  const turns=[contact("ఏమి గురించి అడగండి, ప్రైస్ ఎంత?"),{speaker:"Agent",text:product.answers.pricing!},
    contact("ఏంటి, నీతో మాట్లాడతాగా?"),contact("మీరు ఇక్కడ ఉన్నారండి ఎంత?")];
  const actions:CallFollowupRequest[]=[];
  const say=createCallFollowupDialogue("Telugu",{...followup,token},async action=>{
    actions.push(action);
    return (await send(action)).json();
  },product.answers.website)!;
  const turn=(text:string)=>say(text,new AbortController().signal,{turns});
  const offer=await turn("మీరేం సరిగ్గా మాట్లాడరు, కాదు నాకు వాట్సాప్లో మెసేజ్ పంపగలవా?");
  assert.equal(say.pending(),false);
  offer!.heard!();
  assert.equal(say.pending(),true);
  const reply=await turn("నాకు డీటెయిల్స్ వాట్సాప్లో పెడతావా ఒకసారి?");
  assert.match(reply!.text,/టీమ్/u);
  await turn("వాట్సాప్లో పెడతాను సార్ డీటెయిల్స్ మొత్తం ఇంటర్వ్యూకి సంబంధించిన వెబ్సైట్ లింక్.");
  assert.equal(actions.length,1);
  assert.deepEqual(actions[0].topics,["pricing"]);
  assert.equal(bridge.length,1);
  const message=bridge[0];
  assert.deepEqual(steps.slice(-4),["owner","call","approval","dispatch"]);
  assert.equal(message.action,"sendDetails");
  assert.equal(message.link,convoLink);
  assert.equal(message.phone,phone);
  assert.equal(message.consent,true);
  assert.equal(message.language,"Telugu");
  assert.ok(String(message.details).includes(product.answers.overview!));
  assert.match(String(message.details),/టీమ్/u);
  assert.doesNotMatch(String(message.details),/499|599|wrong|800|private|₹/iu);
  assert.equal(message.website,undefined);
  for (const invalid of [{consent:undefined},{confirmedAt:0},{stepId:"invalid"},{topics:[]}]) {
    assert.equal((await (await send({...actions[0],...invalid})).json()).status,"blocked");
  }
  abortDuringVerification=new AbortController();
  assert.equal((await (await send(actions[0])).json()).status,"blocked");
  assert.equal(bridge.length,1);
});
