import assert from "node:assert/strict";
import { test } from "node:test";
import { createCallFollowupDialogue, type CallFollowupRequest, type RunCallFollowup } from "../lib-live/call-followup";

const signal=new AbortController().signal;
const website="ఇంటర్వ్యూ విన్ డాట్ లైవ్.";
const request="మీరేం సరిగ్గా మాట్లాడరు, కాదు నాకు వాట్సాప్లో మెసేజ్ పంపగలవా?";
const repeat="నాకు డీటెయిల్స్ వాట్సాప్లో పెడతావా ఒకసారి?";
const ambiguous="వాట్సాప్లో పెడతాను సార్ డీటెయిల్స్ మొత్తం ఇంటర్వ్యూకి సంబంధించిన వెబ్సైట్ లింక్.";

function fixture(run:RunCallFollowup=async()=>({status:"accepted"}),whatsapp=true) {
  const calls:CallFollowupRequest[]=[];
  const turn=createCallFollowupDialogue("Telugu",{token:"signed",whatsapp,visits:false},(request,signal)=>{
    calls.push(request);
    return run(request,signal);
  },website)!;
  return {calls,turn:(text:string)=>turn(text,signal)};
}

test("an explicit Telugu second request confirms the heard offer once, a noisy follow-up checks status",async()=>{
  const {calls,turn}=fixture();
  const ask=await turn(request);
  assert.match(ask!.text,/ఈ నంబర్/u);
  assert.match(ask!.text,/లింక్/u);
  assert.equal(calls.length,0);
  ask!.heard!();
  assert.match((await turn(repeat))!.text,/రిక్వెస్ట్ వాట్సాప్‌కి వెళ్లింది/u);
  const reply=(await turn(ambiguous))!.text;
  assert.ok(reply.includes(website));
  assert.match(reply,/వాట్సాప్/u);
  await turn("అవును");
  assert.equal(calls.length,1);
  assert.equal(calls[0].action,"whatsapp.send");
  assert.equal(calls[0].token,"signed");
});

test("short replies can clarify what to share, not silently authorize a message",async()=>{
  const {calls,turn}=fixture();
  (await turn(request))!.heard!();
  const ask=await turn("వెబ్‌సైట్ లింక్");
  assert.match(ask!.text,/ఈ నంబర్/u);
  ask!.heard!();
  assert.match((await turn(ambiguous))!.text,/ఈ నంబర్/u);
  assert.equal(calls.length,0);
  const late=await turn(repeat);
  await turn("మీ పేరేంటి?");
  late!.heard!();
  await turn("అవును");
  assert.equal(calls.length,0);
});

test("a caller may repeat a WhatsApp request after an interruption but has to hear the new offer",async()=>{
  const {calls,turn}=fixture();
  await turn(request);
  const offer=await turn(repeat);
  assert.equal(calls.length,0);
  offer!.heard!();
  await turn("సరే, ఈ నంబర్‌కే పంపండి");
  assert.equal(calls.length,1);
});

test("only explicit safe answers can confirm, never a different recipient or a refusal",async()=>{
  for (const unsafe of [
    "వాట్సాప్‌లో మెసేజ్ పెట్టారా?", "whatsapp lo message pettara?", "వాట్సాప్‌లో లింక్ పంపారా?",
    "నాకు మెసేజ్ పంపొద్దు", "వాట్సాప్‌లో పంపకండి", "కాదు, పంపండి", "పంపించొద్దండి", "ఆ", "WhatsApp support ఉందా?",
    "ఇంకో నంబర్‌కి WhatsApp లో లింక్ పంపండి", "నా ఫ్రెండ్‌కి వాట్సాప్‌లో పంపండి", "Send details on WhatsApp to 9876543210",
    "Can you send the link on WhatsApp instead to my colleague?", "Yes, but don't send it", "Do not WhatsApp me",
    "Don't send the link on WhatsApp", "cancel", "WhatsApp में मत भेजना", "kisi aur ko WhatsApp pe bhej do",
    "yes please book a visit", "never send messages", "What if I said WhatsApp me?", "Did you send the link on WhatsApp?",
  ]) {
    const {calls,turn}=fixture();
    (await turn(request))!.heard!();
    await turn(unsafe);
    assert.equal(calls.length,0,unsafe);
  }
});

test("native and mixed natural requests reach a same-number prompt in the active language",async()=>{
  for(const text of [
    "WhatsApp లో price details పంపించండి", "ఒకసారి నా వాట్సాప్‌కి వెబ్సైట్ లింక్ షేర్ చేస్తారా?",
    "naku whatsapp lo link pampandi", "details WhatsApp lo pettara", "Can you share the website link via WhatsApp please?",
    "Please WhatsApp me the pricing details", "मुझे व्हाट्सऐप पर डिटेल्स भेज दीजिए", "WhatsApp pe link bhej do",
  ]) {
    const {calls,turn}=fixture();
    const reply=await turn(text);
    assert.match(reply!.text,/ఈ నంబర్/u,text);
    assert.equal(calls.length,0);
  }
});

test("no route or an uncertain provider outcome speaks the approved site and stays honest",async()=>{
  const unavailable=fixture(undefined,false);
  for (const line of [request,repeat,ambiguous]) {
    const reply=await unavailable.turn(line);
    assert.ok(reply!.text.includes(website));
    assert.equal(reply!.heard,undefined);
  }
  assert.equal(unavailable.calls.length,0);
  for (const status of ["failed","unknown","blocked","unavailable","sending"] as const) {
    const {calls,turn}=fixture(async()=>({status}));
    (await turn(request))!.heard!();
    for (const line of ["yes",repeat]) {
      const answer=(await turn(line))!.text;
      assert.ok(answer.includes(website));
      assert.doesNotMatch(answer,/వెళ్లింది|పంపాను|పంపించాను/u);
    }
    assert.equal(calls.length,1);
  }
});

test("fresh consent survives only the offered turn, and a language change cannot trigger a second send",async()=>{
  const sent:CallFollowupRequest[]=[];
  const say=createCallFollowupDialogue("Telugu",{token:"signed",whatsapp:true,visits:false},async action=>{
    sent.push(action);
    return {status:"accepted"};
  },website)!;
  for (const interruption of ["Thank you","How much is it?","మీ పేరేంటి?"]) {
    (await say(request,signal))!.heard!();
    await say(interruption,signal);
    await say("yes",signal);
  }
  const delayed=await say(request,signal);
  say.clear();
  delayed!.heard!();
  assert.equal(say.pending(),false);
  (await say(request,signal))!.heard!();
  await say("yes",signal,{language:"English"});
  assert.equal(sent.length,0);
  const offer=await say("Send Windows installation and pricing details on WhatsApp",signal,{language:"English"});
  assert.match(offer!.text,/this number/);
  offer!.heard!();
  await say("yes",signal,{language:"English"});
  assert.deepEqual(sent[0].topics,["windows","pricing"]);
  assert.equal(sent[0].language,"English");
  assert.equal(sent[0].consent,true);
  const again=await say(repeat,signal,{language:"Telugu"});
  assert.match(again!.text,/మళ్లీ పంపడం కుదరట్లేదు/u);
  assert.equal(sent.length,1);
});
