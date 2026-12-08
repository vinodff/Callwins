import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyWorkspace, mutate, prepareShopContact } from "../lib/domain";
import { buildShopPractice } from "../lib/shop-practice";
import { shopLanguages, type ShopProfile } from "../lib/types";
import { ensureContactAllowsCalls } from "../lib-live/recipients";
import { checkLiveReadiness } from "../lib-live/readiness";

const profile={id:"shop-owner",name:"Asha",email:"shop-owner@example.test"};
const shop:ShopProfile={name:"Neighborhood Repairs",kind:"repair",language:"English",hours:"10 am to 6 pm",address:"Market Road",services:"Mixer and fan repairs",priceNotes:"Inspection ₹100"};

test("applying a website draft cannot overwrite an edit saved in another tab",()=>{
  const state=emptyWorkspace(profile);
  mutate(state,{type:"shop.save",shop,baseline:null});
  const baseline={...shop};
  mutate(state,{type:"shop.save",shop:{...shop,hours:"11 am to 7 pm"},baseline});
  assert.throws(()=>mutate(state,{type:"shop.save",shop:{...shop,services:"Website suggested service"},baseline}),{status:409});
  assert.equal(state.shop?.hours,"11 am to 7 pm");
  assert.equal(state.shop?.services,"Mixer and fan repairs");
});

test("shop practice uses saved facts in each supported language and asks a person to confirm unknowns",()=>{
  for (const language of shopLanguages) {
    const localized={...shop,language};
    const hours=buildShopPractice(localized,"hours");
    assert.match(hours.transcript[2].text,/10 am to 6 pm/);
    assert.match(hours.transcript[2].text,/Market Road/);
    assert.equal(hours.request,undefined);
    const services=buildShopPractice(localized,"services");
    assert.match(services.transcript[2].text,/Inspection ₹100/);
    assert.equal(services.request,undefined);
    for (const scenario of ["unknown","booking","human"] as const) {
      const escalation=buildShopPractice(localized,scenario);
      assert.ok(escalation.request);
      assert.doesNotMatch(escalation.transcript[2].text,/₹100|booked|confirmed/);
    }
    assert.ok(buildShopPractice({...localized,hours:""},"hours").request);
  }
});

test("shop setup, callback time, channel permissions and opt-outs stay with the workspace",()=>{
  const state=emptyWorkspace(profile);
  const other=emptyWorkspace({...profile,id:"other"});
  assert.throws(()=>mutate(state,{type:"shop.practice",scenario:"human"}),/Save your shop/);
  assert.throws(()=>mutate(state,{type:"shop.save",shop:{...shop,language:"Tamil"}}),/practice language/);
  mutate(state,{type:"shop.save",shop});
  assert.deepEqual(state.shop,shop);
  assert.throws(()=>mutate(state,{type:"shop.practice",scenario:"hours"}),/does not need a reply/);
  mutate(state,{type:"shop.practice",scenario:"human"});
  assert.equal(mutate(state,{type:"shop.practice",scenario:"human"}),false);
  const practice=state.shopRequests![0];
  assert.equal(practice.source,"practice");
  assert.equal(practice.phone,undefined);
  assert.equal(practice.permissionToCall,false);
  assert.equal(practice.permissionToMessage,false);
  const input={type:"shop.request.add",name:"Buyer",phone:"9876543210",request:"Call back about a mixer repair",permissionToCall:true,permissionToMessage:false};
  assert.throws(()=>mutate(state,{...input,dueAt:"2027-02-30T06:30:00.000Z"}),/valid date and time/);
  const dueAt="2027-02-28T06:30:00.000Z";
  mutate(state,{...input,dueAt});
  assert.equal(mutate(state,{...input,dueAt}),false);
  const contactRequest=state.shopRequests![0];
  assert.equal(contactRequest.phone,"+919876543210");
  assert.equal(contactRequest.dueAt,dueAt);
  assert.equal(contactRequest.permissionToCall,true);
  assert.equal(contactRequest.permissionToMessage,false);
  assert.deepEqual(prepareShopContact(state,contactRequest.id,"call"),{phone:contactRequest.phone,shopName:shop.name});
  assert.throws(()=>prepareShopContact(state,contactRequest.id,"whatsapp"),/permission is unavailable/);
  assert.throws(()=>prepareShopContact(other,contactRequest.id,"call"),/was not found/);
  mutate(state,{...input,request:"Customer asks about pickup",permissionToMessage:true});
  const second=state.shopRequests![0];
  mutate(state,{type:"shop.request.update",id:contactRequest.id,status:"opted-out"});
  assert.equal(second.status,"opted-out");
  assert.equal(second.permissionToCall,false);
  assert.equal(second.permissionToMessage,false);
  assert.throws(()=>prepareShopContact(state,second.id,"whatsapp"),/permission is unavailable/);
  assert.throws(()=>mutate(state,input),/stop contacting/);
  assert.throws(()=>ensureContactAllowsCalls(state,contactRequest.phone!),/do-not-call/);
  assert.doesNotThrow(()=>ensureContactAllowsCalls(other,contactRequest.phone!));
  assert.equal(other.shopRequests,undefined);
});

test("the price practice listens before offering a callback and never creates a live contact",()=>{
  const consent={English:/Yes, please call me after five/,Hindi:/हाँ, पाँच बजे के बाद/,Telugu:/అవునండి, సాయంత్రం ఐదు దాటాక/};
  for (const language of shopLanguages) {
    const localized={...shop,language};
    const preview=buildShopPractice(localized,"price");
    assert.deepEqual(preview.transcript.map(line=>line.speaker),[
      "Receptionist","Customer","Receptionist","Customer","Receptionist","Customer","Receptionist",
    ]);
    assert.match(preview.transcript[2].text,/\?$/);
    assert.match(preview.transcript[4].text,/\?$/);
    assert.match(preview.transcript[5].text,consent[language]);
    assert.doesNotMatch(preview.transcript.map(line=>line.text).join(" "),/₹|discount|छूट|డిస్కౌంట్/i);
    const state=emptyWorkspace(profile);
    mutate(state,{type:"shop.save",shop:localized});
    mutate(state,{type:"shop.practice",scenario:"price"});
    const [request]=state.shopRequests!;
    assert.equal(request.request,preview.request);
    assert.equal(request.source,"practice");
    assert.equal(request.phone,undefined);
    assert.equal(request.permissionToCall,false);
    assert.equal(request.permissionToMessage,false);
  }
});

test("the readiness check makes one unauthenticated health request to the configured gateway for approved accounts",async context=>{
  const config={TAALPOST_ENABLE_LIVE_CALLS:"true",TAALPOST_LIVE_OPERATOR_EMAILS:profile.email,TAALPOST_TELEPHONY_URL:"https://pilot.example.test/pilot/jobs/",TAALPOST_TELEPHONY_TOKEN:"fixture-token-long-enough-for-the-gateway",TAALPOST_LIVE_TEST_NUMBERS:"+919876543210"};
  for (const [key,value] of Object.entries(config)) {
    const previous=process.env[key];
    process.env[key]=value;
    context.after(()=>{if (previous===undefined) delete process.env[key]; else process.env[key]=previous;});
  }
  let checked=0;
  const read=async()=>emptyWorkspace(profile);
  const send:typeof fetch=async(input,init)=>{
    checked++;
    assert.equal(String(input),"https://pilot.example.test/pilot/health");
    assert.equal(init?.method,"GET");
    assert.equal(init?.redirect,"error");
    assert.equal(init?.headers,undefined);
    return Response.json({ok:true});
  };
  assert.deepEqual(await checkLiveReadiness({...profile,trustedIdentity:false},read,send),{status:"practice",approvedRecipients:0,incomingConnected:false});
  assert.equal(checked,0);
  const approved={...profile,trustedIdentity:true};
  assert.deepEqual(await checkLiveReadiness(approved,read,send),{status:"reachable",approvedRecipients:1,incomingConnected:false});
  assert.equal(checked,1);
  assert.equal((await checkLiveReadiness(approved,read,async()=>new Response("Page unavailable"))).status,"unreachable");
  assert.equal((await checkLiveReadiness(approved,read,async()=>{throw new Error("Connection unavailable");})).status,"unreachable");
});
