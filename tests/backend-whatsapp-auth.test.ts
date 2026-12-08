import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { NextRequest } from "next/server";
import { GET, POST } from "../app/api/auth/[action]/route";

const directory=mkdtempSync(join(tmpdir(),"callswins-signup-whatsapp-"));
const password="example password";

function signupEnvironment() {
  Object.assign(process.env,{
    SUPABASE_URL:"",SUPABASE_SECRET_KEY:"",SUPABASE_ANON_KEY:"",SUPABASE_PUBLISHABLE_KEY:"",
    SUPABASE_SERVICE_ROLE_KEY:"",SUPABASE_SECRET_KEYS:"",TAALPOST_PUBLIC_ORIGIN:"",
    TAALPOST_DB_PATH:join(directory,"workspace.sqlite"),CALLSWINS_SIGNUP_OTP_DB:join(directory,"verification.sqlite"),
    CALLSWINS_SIGNUP_OTP_SECRET:"test-fixture-credential-for-signup-1234",CALLSWINS_WHATSAPP_SIGNUP_REQUIRED:"true",
    VOBIZ_WHATSAPP_AUTH_ID:"MA_FIXTURE",VOBIZ_WHATSAPP_AUTH_TOKEN:"whatsapp-fixture-credential",
    CALLSWINS_WHATSAPP_SIGNUP_CHANNEL_ID:"e60425ba-44a9-4c05-9d0e-c98bf585e974",
    CALLSWINS_WHATSAPP_SIGNUP_LANGUAGE:"en_US",CALLSWINS_WHATSAPP_SIGNUP_OTP_TEMPLATE:"verify_signup",
    CALLSWINS_WHATSAPP_SIGNUP_WELCOME_TEMPLATE:"account_created",
  });
}

function send(action:string,value:object,cookie="") {
  return POST(new NextRequest("http://localhost/api/auth/"+action,{
    method:"POST",headers:{"Content-Type":"application/json",Cookie:cookie},body:JSON.stringify(value),
  }),{params:Promise.resolve({action})});
}

test("signup rejects a mismatched email, consumes the WhatsApp code once, and sends only an opted-in welcome",async context=>{
  signupEnvironment();
  let code="";
  const templates:string[]=[];
  const original=globalThis.fetch;
  context.after(()=>{globalThis.fetch=original;});
  globalThis.fetch=async (url,init)=>{
    assert.match(String(url),/api\.vobiz\.ai/);
    const message=JSON.parse(String(init?.body));
    assert.equal(message.to,"+12025550123");
    templates.push(message.template.name);
    if (message.template.name==="verify_signup") code=message.template.components[0].parameters[0].text;
    return Response.json({id:"dda97ae7-9815-4741-a650-a537f9342b1b",status:"pending"},{status:201});
  };
  const settings={email:"signup@example.test",phone:"+12025550123",name:"Shop owner",password,whatsappWelcome:true};
  const challenge=await send("signup-code",settings);
  assert.equal(challenge.status,200);
  const browser=challenge.headers.get("set-cookie")!.split(";")[0];
  const {challengeId}=await challenge.json();
  assert.match(code,/^\d{6}$/);
  assert.equal((await send("signup",{...settings,email:"someone-else@example.test",challengeId,otp:code},browser)).status,400);
  assert.equal((await send("signup",{...settings,challengeId,otp:code})).status,400);
  assert.equal((await send("signup",{...settings,challengeId,otp:code},browser)).status,200);
  assert.equal((await send("signup",{...settings,challengeId,otp:code},browser)).status,400);
  assert.deepEqual(templates,["verify_signup","account_created"]);
});

test("hosted signup gates new accounts, waits for email confirmation, and preserves verification on refresh",async context=>{
  signupEnvironment();
  const now=Date.now();
  const hosted="https://supabase.example.test";
  Object.assign(process.env,{
    SUPABASE_URL:hosted,SUPABASE_PUBLISHABLE_KEY:"supabase-fixture-publishable-key",
    CALLSWINS_WHATSAPP_SIGNUP_ENFORCE_AFTER:new Date(now-60_000).toISOString(),
  });
  const account=(id:string,created:number,confirmed:boolean)=>({
    id,email:id+"@example.test",created_at:new Date(created).toISOString(),
    email_confirmed_at:confirmed ? new Date(now).toISOString() : null,
    user_metadata:{name:"Shop owner"} as {name:string;signup_whatsapp_proof?:string},
  });
  const older=account("older",now-120_000,true);
  const unverified=account("unverified",now,true);
  const verified=account("verified",now,false);
  const accounts=[older,unverified,verified];
  const templates:string[]=[];
  const workspaceReads:string[]=[];
  let code="";
  const settings={email:verified.email,phone:"+12025550124",name:"Shop owner",password,whatsappWelcome:true};
  const profile=(user:typeof verified)=>({id:user.id,email:user.email,name:user.user_metadata.name});
  const tokens=(user:typeof verified,rotated=false)=>({user,access_token:(rotated ? "rotated-" : "access-")+user.id,refresh_token:"refresh-"+user.id});
  context.mock.method(globalThis,"fetch",async (input:URL|string,init?:RequestInit)=>{
    const url=new URL(input);
    if (url.hostname==="api.vobiz.ai") {
      const message=JSON.parse(String(init?.body));
      assert.equal(message.to,settings.phone);
      templates.push(message.template.name);
      if (message.template.name==="verify_signup") code=message.template.components[0].parameters[0].text;
      return Response.json({id:"dda97ae7-9815-4741-a650-a537f9342b1b",status:"pending"},{status:201});
    }
    assert.equal(url.origin,hosted);
    if (url.pathname==="/auth/v1/signup") {
      const data=JSON.parse(String(init?.body));
      assert.equal(data.email,verified.email);
      assert.equal(typeof data.data.signup_whatsapp_proof,"string");
      verified.user_metadata=data.data;
      return Response.json({user:verified});
    }
    if (url.pathname==="/auth/v1/token") {
      const data=JSON.parse(String(init?.body));
      const refreshing=url.searchParams.get("grant_type")==="refresh_token";
      const user=accounts.find(user=>refreshing ? data.refresh_token==="refresh-"+user.id : data.email===user.email);
      assert.ok(user?.email_confirmed_at);
      return Response.json(tokens(user,refreshing));
    }
    if (url.pathname==="/auth/v1/user") {
      const auth=new Headers(init?.headers).get("authorization");
      const user=accounts.find(user=>auth==="Bearer access-"+user.id);
      return user ? Response.json(user) : new Response(null,{status:401});
    }
    if (url.pathname==="/rest/v1/workspaces") {
      const user=accounts.find(user=>url.searchParams.get("owner")==="eq."+user.id);
      assert.ok(user);
      workspaceReads.push(user.id);
      return Response.json([{data:{profile:profile(user)},revision:0}]);
    }
    assert.fail("Unexpected hosted authentication request");
  });
  const current=(cookie:string)=>GET(new NextRequest("http://localhost/api/auth/me",{headers:{Cookie:cookie}}),{params:Promise.resolve({action:"me"})});

  const allowed=await send("login",{email:older.email,password});
  assert.equal(allowed.status,200);
  assert.deepEqual((await allowed.json()).user,profile(older));
  assert.deepEqual((await (await current("taalpost_access=access-older")).json()).user,profile(older));

  assert.equal((await send("login",{email:unverified.email,password})).status,403);
  assert.equal((await (await current("taalpost_access=access-unverified")).json()).user,null);
  assert.equal((await (await current("taalpost_refresh=refresh-unverified")).json()).user,null);
  assert.deepEqual(workspaceReads,[older.id,older.id]);

  const challenge=await send("signup-code",settings);
  assert.equal(challenge.status,200);
  const browser=challenge.headers.get("set-cookie")!.split(";")[0];
  const {challengeId}=await challenge.json();
  assert.match(code,/^\d{6}$/);
  const signup=await send("signup",{...settings,challengeId,otp:code},browser);
  assert.equal(signup.status,200);
  const confirmation=await signup.json();
  assert.equal(confirmation.user,null);
  assert.match(confirmation.message,/confirm your account/);
  assert.deepEqual(templates,["verify_signup"]);

  verified.email_confirmed_at=new Date(now).toISOString();
  const login=await send("login",{email:verified.email,password});
  assert.equal(login.status,200);
  assert.deepEqual((await login.json()).user,profile(verified));
  const refreshed=await current("taalpost_access=expired; taalpost_refresh=refresh-verified");
  assert.deepEqual((await refreshed.json()).user,profile(verified));
  assert.match(refreshed.headers.get("set-cookie") ?? "",/taalpost_access=rotated-verified/);
  assert.deepEqual(workspaceReads,[older.id,older.id,verified.id,verified.id]);
  assert.deepEqual(templates,["verify_signup","account_created"]);
});
