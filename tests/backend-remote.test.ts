import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { POST as submitRequest } from "../app/api/requests/route";
import { emptyWorkspace, mutate } from "../lib/domain";
import { remoteAdminRequest, remoteLead, remoteMode, remoteSign, remoteUpdate, remoteUser, remoteWorkspace } from "../lib/remote";

const user = { id:"11111111-1111-1111-1111-111111111111",email:"test@example.invalid",name:"Test" };
test.beforeEach(()=>{
  process.env.SUPABASE_URL = "https://placeholder.invalid";
  process.env.SUPABASE_ANON_KEY = "mock-public-key";
  delete process.env.SUPABASE_PUBLISHABLE_KEY;
  delete process.env.SUPABASE_SECRET_KEY;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
});

test("Supabase adapter handles duplicate initialization and retries a concurrent write against the latest revision",async context=>{
  const original=emptyWorkspace({...user,email:"old-owner@example.test",name:"Saved display name"});
  const concurrent=structuredClone(original);
  mutate(concurrent,{type:"contact.add",name:"Concurrent contact",phone:"9000000040"});
  let reads=0,patches=0;
  context.mock.method(globalThis,"fetch",async(input:URL|string,options:RequestInit)=>{
    const url=new URL(input),headers=new Headers(options.headers);
    assert.equal(headers.get("Authorization"),"Bearer owner-token");assert.equal(headers.get("apikey"),"mock-public-key");
    if (options.method==="GET") {
      reads++;
      if (reads===1) return Response.json([]);
      const newest=reads>=4;
      return Response.json([{data:newest ? concurrent:original,revision:newest ? 2:1}]);
    }
    if (options.method==="POST") return Response.json({error:"concurrent create"},{status:409});
    assert.equal(options.method,"PATCH");patches++;
    if (patches===1) return Response.json([]);
    assert.equal(url.searchParams.get("revision"),"eq.2");
    const row=JSON.parse(String(options.body));assert.equal(row.data.contacts.length,2);assert.equal(row.revision,3);
    assert.deepEqual(row.data.profile,{...user,name:"Saved display name"});
    return Response.json([{revision:3}]);
  });
  const loaded=await remoteWorkspace(user,"owner-token");
  assert.equal(loaded.revision,1);
  assert.deepEqual(loaded.data.profile,{...user,name:"Saved display name"});
  const updated=await remoteUpdate(user.id,"owner-token",state=>mutate(state,{type:"contact.add",name:"New contact",phone:"9000000041"}),user);
  assert.equal(updated.contacts.length,2);assert.equal(patches,2);
});

test("Supabase authentication refreshes an expired token and supports confirmation-required registration",async context=>{
  context.mock.method(globalThis,"fetch",async(input:URL|string,options:RequestInit)=>{
    const url=new URL(input);
    if (url.pathname.endsWith("/user")) return Response.json({},{status:401});
    if (url.pathname.endsWith("/signup")) return Response.json({id:user.id,email:user.email});
    assert.equal(url.searchParams.get("grant_type"),"refresh_token");assert.equal(JSON.parse(String(options.body)).refresh_token,"old-refresh");
    return Response.json({user:{...user,user_metadata:{name:user.name}},access_token:"new-access",refresh_token:"new-refresh"});
  });
  const refreshed=await remoteUser("old-access","old-refresh");
  assert.equal(refreshed.verifiedEmail,false,"A refreshed account without an email confirmation cannot authorize live calls.");
  assert.deepEqual(refreshed,{user,access:"new-access",refresh:"new-refresh",verifiedEmail:false});
  const signup=await remoteSign("signup",user.email,"password",user.name);
  assert.equal(signup.user,null);assert.match(signup.message || "",/confirm/);
});

test("incomplete Supabase configuration surfaces a connection error",()=>{
  delete process.env.SUPABASE_ANON_KEY;
  assert.throws(remoteMode,/incomplete/);
  delete process.env.SUPABASE_URL;
  process.env.SUPABASE_SECRET_KEY="sb_secret_test";
  assert.throws(remoteMode,/incomplete/);
});

test("Supabase keeps the publishable key and user access token in separate headers",async context=>{
  process.env.SUPABASE_PUBLISHABLE_KEY="sb_publishable_test";
  process.env.SUPABASE_SECRET_KEY="sb_secret_test";
  const calls=context.mock.method(globalThis,"fetch",async(_input: string, options:RequestInit)=>{
    const headers=new Headers(options.headers);
    assert.equal(headers.get("apikey"),"sb_publishable_test");
    assert.equal(headers.get("Authorization"),"Bearer owner-token");
    return Response.json([{data:emptyWorkspace(user),revision:1}]);
  });
  assert.equal((await remoteWorkspace(user,"owner-token")).revision,1);
  assert.equal(calls.mock.callCount(),1);
});

for(const credential of ["modern","legacy"] as const) {
  test(`Supabase ${credential} server credentials authorize lead intake and both protected RPCs`,async context=>{
    process.env.SUPABASE_SERVICE_ROLE_KEY="legacy-test-service-role";
    if(credential==="modern") process.env.SUPABASE_SECRET_KEY="sb_secret_test";
    const key=process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
    const expectedBearer=credential==="modern" ? null : "Bearer " + key;
    const calls=context.mock.method(globalThis,"fetch",async(input: string, options:RequestInit)=>{
      const endpoint=new URL(input);
      const headers=new Headers(options.headers);
      assert.equal(headers.get("apikey"),key);
      assert.equal(headers.get("Authorization"),expectedBearer);
      assert.equal(options.redirect,"error");
      if(endpoint.pathname.endsWith("taalpost_submit_request")) return Response.json("saved");
      if(endpoint.pathname.endsWith("taalpost_running_workspaces")) return Response.json([{owner:user.id}]);
      if(endpoint.searchParams.get("select")==="owner") return Response.json([{owner:user.id}]);
      if(options.method==="GET") return Response.json([{data:emptyWorkspace(user),revision:1}]);
      assert.equal(options.method,"PATCH");
      return Response.json([{revision:2}]);
    });
    const updated=await remoteLead("local-lead-token",state=>mutate(state,{type:"contact.add",name:"Lead contact",phone:"9000000042"}));
    assert.equal(updated.contacts.length,1);
    const inbox=await submitRequest(new Request("http://localhost/api/requests",{
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({
        id:randomUUID(),kind:"contact",name:"Inbox contact",business:"Test business",
        email:"test@example.invalid",phone:"9000000043",message:"This is a test message.",
        teamSize:"10",industry:"Testing",volume:"10",
      }),
    }));
    assert.equal(inbox.status,201);
    const owners=await remoteAdminRequest("/rest/v1/rpc/taalpost_running_workspaces","POST",{batch_offset:0});
    assert.deepEqual(await owners.json(),[{owner:user.id}]);
    assert.equal(calls.mock.callCount(),5);
  });
}

test("privileged calls fail closed without a configured server key",async context=>{
  const calls=context.mock.method(globalThis,"fetch",async()=>Response.json([]));
  await assert.rejects(remoteLead("local-lead-token",()=>{}),/secret key is missing/);
  assert.equal(calls.mock.callCount(),0);
});
