import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { GET, POST } from "../app/api/auth/[action]/route";

process.env.SUPABASE_URL="https://auth.example.invalid";
process.env.SUPABASE_ANON_KEY="test-key";
process.env.TAALPOST_GOOGLE_SIGN_IN="true";
process.env.TAALPOST_PUBLIC_ORIGIN="https://taalpost.example.invalid";
const origin=process.env.TAALPOST_PUBLIC_ORIGIN;
function start(action:string,data:unknown,cookie="") {
  const request=new NextRequest(origin+"/api/auth/"+action,{method:"POST",headers:{"Content-Type":"application/json",Origin:origin,Cookie:cookie},body:JSON.stringify(data)});
  return POST(request,{params:Promise.resolve({action})});
}
function finish(cookie:string) {
  const request=new NextRequest(origin+"/api/auth/callback?code=test-one-time-code",{headers:{Cookie:cookie}});
  return GET(request,{params:Promise.resolve({action:"callback"})});
}
const shortCookie=(cookies:string[],prefix:string)=>cookies.find(c=>c.startsWith(prefix))!.split(";")[0];

test("Google PKCE exchanges a matching browser verifier and accepts only workspace destinations",async context=>{
  const startResult=await start("google",{next:"https://elsewhere.invalid"});
  const result=await startResult.json();
  const url=new URL(result.url);
  assert.equal(url.origin,process.env.SUPABASE_URL);
  assert.equal(url.searchParams.get("provider"),"google");
  assert.equal(url.searchParams.get("redirect_to"),origin+"/api/auth/callback");
  const verifierCookie=startResult.headers.getSetCookie()[0];
  assert.match(verifierCookie,/Path=\/api\/auth\/callback/);assert.match(verifierCookie,/HttpOnly/);assert.match(verifierCookie,/Secure/);
  context.mock.method(globalThis,"fetch",async(input:URL|string,options:RequestInit)=>{
    const body=JSON.parse(String(options.body));
    assert.match(String(input),/grant_type=pkce/);assert.equal(body.auth_code,"test-one-time-code");
    assert.equal(createHash("sha256").update(body.code_verifier).digest("base64url"),url.searchParams.get("code_challenge"));
    return Response.json({access_token:"test-access",refresh_token:"test-refresh",user:{id:"demo",email:"test@example.invalid"}});
  });
  const missing=await finish("");assert.equal(missing.headers.get("location"),origin+"/login?authError=expired");
  const callback=await finish(verifierCookie.split(";")[0]);
  assert.equal(callback.headers.get("location"),origin+"/workspace");
  assert.match(shortCookie(callback.headers.getSetCookie(),"taalpost_access"),/test-access$/);
  assert.match(callback.headers.get("Referrer-Policy") || "",/no-referrer/);
});
test("password recovery requires the browser verifier and scopes the temporary session to reset",async context=>{
  let challenge="",requests=0;
  context.mock.method(globalThis,"fetch",async(input:URL|string,options:RequestInit)=>{
    requests++;
    const url=new URL(input),body=JSON.parse(String(options.body));
    if (url.pathname.endsWith("/recover")) {
      assert.equal(url.searchParams.get("redirect_to"),origin+"/api/auth/callback");
      challenge=body.code_challenge;assert.equal(body.email,"test@example.invalid");return Response.json({});
    }
    if (url.pathname.endsWith("/token")) {
      assert.equal(createHash("sha256").update(body.code_verifier).digest("base64url"),challenge);
      return Response.json({access_token:"test-recovery-access",refresh_token:"test-refresh",user:{id:"sample"}});
    }
    assert.equal(options.method,"PUT");assert.equal(url.pathname,"/auth/v1/user");
    assert.equal(new Headers(options.headers).get("Authorization"),"Bearer test-recovery-access");
    assert.deepEqual(body,{password:"recovered passphrase"});
    return Response.json({id:"sample"});
  });
  const recovery=await start("forgot",{email:"test@example.invalid"});
  assert.deepEqual(Object.keys(await recovery.json()),["message"]);
  const callback=await finish(shortCookie(recovery.headers.getSetCookie(),"taalpost_pkce"));
  assert.equal(callback.headers.get("location"),origin+"/login?reset=1");
  const emitted=callback.headers.getSetCookie();
  assert.equal(emitted.some(c=>c.startsWith("taalpost_access=")),false);
  assert.match(emitted.find(c=>c.startsWith("taalpost_recovery=")) || "",/Path=\/api\/auth\/reset/);
  assert.equal((await start("reset",{password:"new passphrase"})).status,401);
  const cookie=shortCookie(emitted,"taalpost_recovery");
  assert.equal((await start("reset",{password:"tiny"},cookie)).status,400);
  const updated=await start("reset",{password:"recovered passphrase"},cookie);
  assert.equal(updated.status,200);assert.match(updated.headers.getSetCookie()[0],/Max-Age=0/);
  assert.equal(requests,3);
});
test("OAuth accepts browser continuation without embedding large draft text in cookies",async context=>{
  const next="/workspace/agents?brief="+encodeURIComponent("कॉल".repeat(1000));
  const response=await start("google",{next,resume:true});
  const value=shortCookie(response.headers.getSetCookie(),"taalpost_pkce");assert(value.length<350);
  context.mock.method(globalThis,"fetch",async()=>Response.json({access_token:"test-access",refresh_token:"test-refresh",user:{id:"sample"}}));
  assert.equal((await finish(value)).headers.get("location"),origin+"/login?oauth=complete");
});
