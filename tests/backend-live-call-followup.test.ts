import assert from "node:assert/strict";
import { test } from "node:test";
import { callbackRunner, createCallFollowupDialogue, type CallFollowupRequest } from "../lib-live/call-followup";

const grant={token:"fixture.signature",whatsapp:true,visits:true};
const signal=AbortSignal.timeout(10_000);
const slot={id:"verified-slot.signature",startsAt:"2032-07-21T03:30:00.000Z"};

test("interest, an interrupted question and a declined WhatsApp request cannot trigger a send",async()=>{
  const submitted:CallFollowupRequest[]=[];
  const turn=createCallFollowupDialogue("Telugu",grant,async action=>{
    submitted.push(action);
    return {status:"accepted"};
  })!;
  for (const text of ["I'm interested", "yes", "వివరాలు కావాలి", "whatsapp me on +12025550101"]) {
    assert.equal(await turn(text,signal),undefined);
  }
  const ask=await turn("వాట్సాప్‌లో లింక్ పంపండి అండి",signal);
  assert.match(ask!.text,/ఈ నంబర్/);
  await turn("అవును",signal);
  assert.equal(submitted.length,0,"The caller never heard the permission question.");
  const retry=await turn("వాట్సాప్‌లో లింక్ పంపండి అండి",signal);
  retry?.heard?.();
  assert.match((await turn("వద్దు",signal))!.text,/సరే/);
  await turn("అవును",signal);
  assert.equal(submitted.length,0);
  (await turn("WhatsApp me",signal))?.heard?.();
  assert.equal(await turn("yes book it",signal),undefined);
  assert.equal(submitted.length,0);
  const offer=await turn("WhatsApp me",signal);
  offer?.heard?.();
  assert.match((await turn("yes please",signal))!.text,/రిక్వెస్ట్ వాట్సాప్‌కి వెళ్లింది/);
  assert.deepEqual(submitted.map(({action,token,slotId})=>({action,token,slotId})),[{action:"whatsapp.send",token:grant.token,slotId:undefined}]);
  assert.match((await turn("WhatsApp me",signal))!.text,/కుదరట్లేదు/);
  assert.equal(submitted.length,1);
});

test("booking uses the signed slot in the spoken offer and confirms only as returned",async()=>{
  const submitted:CallFollowupRequest[]=[];
  const turn=createCallFollowupDialogue("Hindi",grant,async action=>{
    submitted.push(action);
    if(action.action==="visit.change.options")return {status:"options",slots:[slot]};
    if(action.action==="visit.change.confirm")return {status:"rescheduled",startsAt:slot.startsAt};
    return {status:"unavailable"};
  })!;
  const offer=await turn("मेरी साइट विज़िट का समय बदल दीजिए",signal);
  assert.match(offer!.text,/9:00/);
  assert.match(offer!.text,/भारतीय समय/);
  assert.deepEqual(submitted.map(r=>r.action),["visit.change.options"]);
  offer?.heard?.();
  const booked=await turn("हाँ जी",signal);
  assert.match(booked!.text,/साइट विज़िट अब/);
  assert.equal(submitted.at(-1)?.slotId,slot.id);
  assert.equal(submitted.at(-1)?.action,"visit.change.confirm");
  assert.equal(await turn("हाँ जी",signal),undefined);
});

test("a stale availability response cannot be announced as confirmed",async()=>{
  const turn=createCallFollowupDialogue("English",grant,async request=>
    request.action==="visit.options" ? {status:"options",slots:[slot]} : {status:"conflict"})!;
  (await turn("Can you book a site visit?",signal))?.heard?.();
  assert.match((await turn("yes",signal))!.text,/no longer available/);
});

test("the gateway uses a fixed authenticated callback without following redirects",async()=>{
  assert.throws(()=>callbackRunner("http://non-loopback.example.com/action","fixture"),/Invalid/);
  const runner=callbackRunner("http://127.0.0.1:3227/api/live/actions","fixture",async (input,init)=>{
    assert.equal(String(input),"http://127.0.0.1:3227/api/live/actions");
    assert.equal(init?.redirect,"error");
    assert.equal(new Headers(init?.headers).get("authorization"),"Bearer fixture");
    return Response.json({status:"options",slots:[slot,{id:"https://elsewhere.invalid",startsAt:slot.startsAt}]});
  })!;
  assert.deepEqual(await runner({token:grant.token,action:"visit.options",stepId:"fixture"},signal),{status:"options",slots:[slot]});
});
