import assert from "node:assert/strict";
import {mkdtempSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";
import {emptyWorkspace, mutate, prepareShopContact} from "../lib/domain";
import {localRegister, localUpdate, localWorkspace} from "../lib/local";
import {missedCallNoMessage, type ShopProfile} from "../lib/types";
import {findBoundInboundShop, getInboundShop, inboundDestinationFor, inboundStorageReady, saveInboundRequest} from "../lib-live/inbound-store";

const destination="+12025550171", otherDestination="+12025550172", caller="+12025550173", shopNumber="+12025550174";
const details:ShopProfile={name:"Hill Repairs",kind:"repair",language:"English",hours:"",address:"",services:"",priceNotes:""};
const dbPath=join(mkdtempSync(join(tmpdir(),"callswins-inbound-")),"test.sqlite");
test.beforeEach(()=>{
  process.env.TAALPOST_DB_PATH=dbPath;
  for (const key of ["SUPABASE_URL","SUPABASE_ANON_KEY","SUPABASE_PUBLISHABLE_KEY","SUPABASE_SECRET_KEY","SUPABASE_SERVICE_ROLE_KEY","CALLSWINS_INBOUND_ROUTES"]) {
    delete process.env[key];
  }
});

test("a forwarded call stays with its first shop through reassignment and duplicate answer or hangup deliveries",async()=>{
  const {user:a}=await localRegister("a@example.test","A");
  const {user:b}=await localRegister("b@example.test","B");
  localUpdate(a.id,state=>mutate(state,{type:"shop.save",shop:details}));
  localUpdate(b.id,state=>mutate(state,{type:"shop.save",shop:{...details,name:"Other shop"}}));
  process.env.CALLSWINS_INBOUND_ROUTES=JSON.stringify({[destination]:{ownerId:a.id,shopNumber},[otherDestination]:b.id});
  assert.equal(await inboundStorageReady(),true);
  assert.equal(inboundDestinationFor(a.id),destination);
  assert.equal(await getInboundShop(caller,"unknown-answer"),null);
  assert.equal(await findBoundInboundShop("absent-call"),null);
  const input={ownerId:a.id,destination,callId:"real-carrier-call"};
  await assert.rejects(saveInboundRequest(input),/no matching answer/);
  for (const result of await Promise.all([getInboundShop(destination,input.callId),getInboundShop(destination,input.callId)])) {
    assert.equal(result?.ownerId,a.id);
  }
  assert.equal(await getInboundShop(otherDestination,input.callId),null);
  assert.equal((await findBoundInboundShop(input.callId))?.name,details.name);
  assert.equal(localWorkspace(a.id).shopRequests,undefined);
  const hangup=await saveInboundRequest(input);
  assert.equal(hangup.request,missedCallNoMessage);
  assert.equal(hangup.inboundVersion,0);
  assert.equal(hangup.ownerAlertAt,undefined);
  assert.equal(hangup.permissionToCall,false);
  const active=await saveInboundRequest({...input,need:"  Need\n a   fan repair. ",caller});
  assert.equal(active.request,"Need a fan repair.");
  assert.equal(active.phone,caller);
  assert.ok(active.ownerAlertAt);
  assert.throws(()=>prepareShopContact(localWorkspace(a.id),active.id,"call"),/permission/);
  assert.equal(active.inboundVersion,1);
  localUpdate(a.id,ws=>mutate(ws,{type:"shop.request.update",id:active.id,status:"done",version:active.inboundVersion}));
  await Promise.all([saveInboundRequest({...input,caller,callbackRequested:true}),saveInboundRequest(input)]);
  let state=localWorkspace(a.id);
  assert.equal(state.shopRequests?.length,1);
  const enriched=state.shopRequests![0];
  assert.ok(enriched.ownerAlertAt!>active.ownerAlertAt);
  assert.equal(enriched.status,"open");
  assert.equal(enriched.alertReadAt,undefined);
  assert.deepEqual(prepareShopContact(state,active.id,"call"),{phone:caller,shopName:details.name});
  assert.throws(()=>prepareShopContact(state,active.id,"whatsapp"),/permission/);
  await assert.rejects(saveInboundRequest({...input,caller:"+12025550175",callbackRequested:true}),/does not match/);
  assert.equal(enriched.inboundVersion,2);
  localUpdate(a.id,ws=>mutate(ws,{type:"shop.alert.read",id:active.id,version:enriched.inboundVersion}));
  const replay=await saveInboundRequest({...input,caller,need:"Conflicting repeated message.",callbackRequested:true});
  assert.equal(replay.ownerAlertAt,enriched.ownerAlertAt);
  assert.equal(replay.inboundVersion,enriched.inboundVersion);
  assert.ok(replay.alertReadAt);
  assert.equal(replay.request,active.request);
  await getInboundShop(destination,"hangup-before-need");
  const placeholder=await saveInboundRequest({...input,callId:"hangup-before-need"});
  localUpdate(a.id,ws=>mutate(ws,{type:"shop.request.update",id:placeholder.id,status:"done",version:placeholder.inboundVersion}));
  const delayed=await saveInboundRequest({...input,callId:"hangup-before-need",need:"Is pickup available?"});
  assert.equal(delayed.status,"open");
  assert.ok(delayed.ownerAlertAt);
  localUpdate(a.id,ws=>mutate(ws,{type:"shop.request.update",id:active.id,status:"opted-out"}));
  assert.equal((await saveInboundRequest({...input,caller,callbackRequested:true})).permissionToCall,false);
  await getInboundShop(destination,"later-call");
  const later=await saveInboundRequest({...input,callId:"later-call",caller,callbackRequested:true});
  assert.equal(later.status,"opted-out");
  assert.equal(later.permissionToCall,false);
  for (const [i,presented] of [destination,shopNumber,"anonymous",otherDestination].entries()) {
    const callId="suppressed-"+i;
    await getInboundShop(destination,callId);
    const blocked=await saveInboundRequest({...input,callId,caller:presented,callbackRequested:true});
    assert.equal(blocked.phone,undefined);
    assert.equal(blocked.permissionToCall,false);
  }
  process.env.CALLSWINS_INBOUND_ROUTES=JSON.stringify({[destination]:b.id});
  assert.equal(await getInboundShop(destination,input.callId),null);
  await assert.rejects(findBoundInboundShop(input.callId),{status:410});
  await assert.rejects(saveInboundRequest(input),/no longer assigned/);
  await assert.rejects(saveInboundRequest({...input,ownerId:b.id}),/no matching answer/);
  state=localWorkspace(b.id);
  assert.equal(state.shopRequests,undefined);
});

test("a stale read or completion cannot hide newly confirmed callback information",async()=>{
  const {user}=await localRegister("stale-callback@example.test","Owner");
  localUpdate(user.id,ws=>mutate(ws,{type:"shop.save",shop:details}));
  process.env.CALLSWINS_INBOUND_ROUTES=JSON.stringify({[destination]:user.id});
  const call={ownerId:user.id,callId:"read-before-confirm",destination};
  await getInboundShop(destination,call.callId);
  const note=await saveInboundRequest({...call,need:"Can I collect my order?"});
  const confirmed=await saveInboundRequest({...call,caller,callbackRequested:true});
  assert.equal(confirmed.ownerAlertAt,note.ownerAlertAt);
  const commands=[{type:"shop.alert.read",id:note.id},{type:"shop.request.update",id:note.id,status:"done"}];
  for (const command of commands) {
    for (const old of [undefined,note.inboundVersion]) {
      assert.throws(()=>localUpdate(user.id,ws=>mutate(ws,{...command,version:old})),{status:409});
    }
  }
  const stillOpen=localWorkspace(user.id).shopRequests![0];
  assert.equal(stillOpen.status,"open");
  assert.equal(stillOpen.alertReadAt,undefined);
  assert.equal(stillOpen.permissionToCall,true);
  for (const command of commands) localUpdate(user.id,ws=>mutate(ws,{...command,version:confirmed.inboundVersion}));
  assert.equal(localWorkspace(user.id).shopRequests![0].status,"done");
  // Existing rows from before versioned acknowledgements remain usable.
  localUpdate(user.id,ws=>{delete ws.shopRequests![0].inboundVersion;});
  localUpdate(user.id,ws=>mutate(ws,{type:"shop.request.update",id:note.id,status:"done"}));
});

test("hosted intake uses the pinned receipt and preserves a concurrent owner opt-out during a revision retry",async context=>{
  const profile={id:"11111111-1111-4111-8111-111111111111",email:"shop@example.test",name:"Shop"};
  process.env.SUPABASE_URL="https://database.example.test";
  process.env.SUPABASE_PUBLISHABLE_KEY="test-public";
  process.env.SUPABASE_SECRET_KEY="sb_secret_testing";
  process.env.CALLSWINS_INBOUND_ROUTES=JSON.stringify({[destination]:profile.id});
  const state=emptyWorkspace(profile);
  state.shop=details;
  let pinned:unknown=null;
  let patches=0;
  context.mock.method(globalThis,"fetch",async(input:string,init:RequestInit)=>{
    const url=new URL(input);
    assert.equal(new Headers(init.headers).get("apikey"),"sb_secret_testing");
    if (url.pathname.endsWith("callswins_inbound_calls")) {
      if (init.method==="POST") {
        if (pinned) return new Response(null,{status:409});
        const receipt=JSON.parse(String(init.body));
        assert.deepEqual(Object.keys(receipt).sort(),["call_key","destination","owner"]);
        assert.match(receipt.call_key,/^[a-f0-9]{64}$/);
        pinned=receipt;
        return new Response(null,{status:201});
      }
      return Response.json(pinned ? [pinned] : []);
    }
    assert.equal(url.searchParams.get("owner"),"eq."+profile.id);
    if (url.searchParams.get("select")==="shop:data->shop") return Response.json([{shop:details}]);
    if (init.method==="GET") return Response.json([{data:state,revision:1+patches}]);
    ++patches;
    if (patches===1) {
      mutate(state,{type:"contact.add",name:"Repeat caller",phone:caller});
      mutate(state,{type:"contact.dnd",id:state.contacts[0].id,dnd:true});
      return Response.json([]);
    }
    assert.equal(url.searchParams.get("revision"),"eq.2");
    const update=JSON.parse(String(init.body));
    assert.equal(update.data.shopRequests[0].permissionToCall,false);
    return Response.json([{revision:3}]);
  });
  assert.equal(await inboundStorageReady(),true);
  assert.equal((await getInboundShop(destination,"hosted-call"))?.ownerId,profile.id);
  assert.equal((await getInboundShop(destination,"hosted-call"))?.ownerId,profile.id);
  const row=await saveInboundRequest({ownerId:profile.id,destination,callId:"hosted-call",caller,need:"Order status",callbackRequested:true});
  assert.equal(row.status,"opted-out");
  assert.equal(row.ownerAlertAt,undefined);
  assert.equal(patches,2);
});
