import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, test } from "node:test";
import { NextRequest } from "next/server";
import { GET, POST } from "../app/api/shop/inbound-setup/route";
import { emptyWorkspace, mutate } from "../lib/domain";
import { localOwnerEmail, localRegister, localUpdate } from "../lib/local";
import type { ShopRequest, Workspace } from "../lib/types";
import { attachMissedCallEmailNotice, deliverOwnerAlerts, emailPreference, setEmailPreference } from "../lib-live/missed-call-email";

const owner = randomUUID();
const email = "owner@example.test";
const now = Date.now();
let workspace: Workspace;
let request: ShopRequest;
const update = async (apply: (state: Workspace) => void | false) => { apply(workspace); return workspace; };

beforeEach(() => {
  process.env.RESEND_API_KEY = "unit-test-fixture";
  process.env.CALLSWINS_ALERT_SIGNING_KEY = "unit-test-persistent-alerts-signing-key";
  process.env.CALLSWINS_ALERT_FROM = "alerts@example.test";
  process.env.CALLSWINS_OWNER_ALERT_EMAILS = JSON.stringify({[owner]: email});
  process.env.TAALPOST_PUBLIC_ORIGIN = "https://calls.example.test";
  workspace = emptyWorkspace({id: owner, name: "Example Shop", email});
  request = {id: randomUUID(), source: "missed-call", status: "open", name: "Customer", request: "Private request detail",
    phone: "+12025550123", permissionToCall: true, permissionToMessage: false,
    createdAt: new Date(now).toISOString(), ownerAlertAt: new Date(now).toISOString()};
  workspace.shopRequests = [request];
});

test("missed-call email needs an opted-in owner, a server-created notice and the original approved address", async () => {
  attachMissedCallEmailNotice(owner, workspace, request);
  assert.equal(request.emailNotice, undefined);
  assert.equal(emailPreference(owner, "other@example.test", workspace).emailAvailable, false);
  setEmailPreference(owner, email, workspace, true);
  assert.deepEqual(emailPreference(owner, email, workspace), {emailAvailable:true,emailAlerts:true});
  assert.equal(request.emailNotice, undefined);
  attachMissedCallEmailNotice(owner, workspace, request);
  workspace.shopRequests!.unshift({...request, id:randomUUID()});
  let sends = 0;
  const send: typeof fetch = async (url, init) => {
    sends++;
    assert.equal(url,"https://api.resend.com/emails");
    const payload = JSON.parse(String(init?.body));
    assert.deepEqual(payload.to,[email]);
    assert.match(payload.text,/https:\/\/calls\.example\.test\/workspace\/shop\?view=missed-calls#missed-calls/);
    assert.ok(!payload.text.includes(request.phone!) && !payload.text.includes(request.request));
    assert.match(new Headers(init?.headers).get("Idempotency-Key") || "", /^shop-missed-call\/[a-f0-9]{64}$/);
    return Response.json({id:"message-1"});
  };
  assert.deepEqual(await deliverOwnerAlerts(owner,update,async () => email,send,now),{accepted:1,failed:0});
  assert.deepEqual(await deliverOwnerAlerts(owner,update,async () => email,send,now+1_000),{accepted:0,failed:0});
  assert.equal(sends,1);
  process.env.CALLSWINS_OWNER_ALERT_EMAILS = JSON.stringify({[owner]:"replacement@example.test"});
  assert.equal(emailPreference(owner,"replacement@example.test",workspace).emailAlerts,false);
});

test("delivery resumes after an outage with one key and stops after acknowledgement or the retry window", async () => {
  setEmailPreference(owner,email,workspace,true);
  attachMissedCallEmailNotice(owner,workspace,request);
  const keys: (string | null)[] = [];
  const unavailable: typeof fetch = async (_url, init) => {
    keys.push(new Headers(init?.headers).get("Idempotency-Key"));
    return new Response(null,{status:503});
  };
  assert.equal((await deliverOwnerAlerts(owner,update,async () => email,unavailable,now)).failed,1);
  assert.equal((await deliverOwnerAlerts(owner,update,async () => email,unavailable,now+1_000)).failed,0);
  assert.equal((await deliverOwnerAlerts(owner,update,async () => email,unavailable,now+70_000)).failed,1);
  assert.equal(keys.length,2);
  assert.equal(keys[0],keys[1]);
  request.alertReadAt = new Date(now).toISOString();
  assert.equal((await deliverOwnerAlerts(owner,update,async () => email,unavailable,now+300_000)).failed,0);
  delete request.alertReadAt;
  assert.equal((await deliverOwnerAlerts(owner,update,async () => email,unavailable,now+24*3600_000)).failed,0);
  setEmailPreference(owner,email,workspace,false);
  assert.equal((await deliverOwnerAlerts(owner,update,async () => email,unavailable,now+300_000)).failed,0);
  assert.equal(keys.length,2);
});

test("rotating the delivery credential preserves a notice, and changing the owner's account address prevents delivery to the old one", async () => {
  setEmailPreference(owner,email,workspace,true);
  attachMissedCallEmailNotice(owner,workspace,request);
  process.env.RESEND_API_KEY = "replacement-transport-key";
  assert.equal(emailPreference(owner,email,workspace).emailAlerts,true);
  let messages = 0;
  const send: typeof fetch = async (_url,init) => {
    messages++;
    assert.equal(new Headers(init?.headers).get("Authorization"),"Bearer replacement-transport-key");
    return Response.json({id:"accepted"});
  };
  await deliverOwnerAlerts(owner,update,async () => "changed@example.test",send,now);
  assert.equal(messages,0);
  await deliverOwnerAlerts(owner,update,async () => email,send,now+65_000);
  assert.equal(messages,1);
});

test("only the assigned shop owner can see their destination and enable email alerts", async () => {
  for (const key of ["SUPABASE_URL","SUPABASE_PUBLISHABLE_KEY","SUPABASE_ANON_KEY","SUPABASE_SECRET_KEY","SUPABASE_SERVICE_ROLE_KEY"]) delete process.env[key];
  process.env.TAALPOST_DB_PATH = join(mkdtempSync(join(tmpdir(),"callswins-setup-")),"workspace.sqlite");
  process.env.VOBIZ_AUTH_TOKEN = "local-voice-fixture";
  const assigned = await localRegister(email,"Owner","test-owner-password");
  const other = await localRegister("other@example.test","Other","test-owner-password");
  const destination = "+12025550101";
  localUpdate(assigned.user.id,state=>mutate(state,{type:"shop.save",shop:{name:"Shop",kind:"repair",language:"English"}}));
  process.env.CALLSWINS_INBOUND_ROUTES = JSON.stringify({[destination]:assigned.user.id});
  process.env.CALLSWINS_OWNER_ALERT_EMAILS = JSON.stringify({[assigned.user.id]:email});
  const endpoint = process.env.TAALPOST_PUBLIC_ORIGIN + "/api/shop/inbound-setup";
  const get = (access:string) => GET(new NextRequest(endpoint,{headers:{Cookie:"taalpost_access="+access}}));
  const post = (access:string,emailAlerts:boolean) => POST(new NextRequest(endpoint,{method:"POST",headers:{Cookie:"taalpost_access="+access,"Content-Type":"application/json"},body:JSON.stringify({emailAlerts})}));
  assert.equal((await get("invalid")).status,401);
  assert.deepEqual(await (await get(other.access)).json(),{destination:null,configured:false,hindiAvailable:false,emailAvailable:false,emailAlerts:false});
  assert.equal((await post(other.access,true)).status,409);
  assert.equal(localOwnerEmail(assigned.user.id),email);
  assert.deepEqual(await (await get(assigned.access)).json(),{destination,configured:true,hindiAvailable:false,emailAvailable:true,emailAlerts:false});
  assert.equal((await (await post(assigned.access,true)).json()).emailAlerts,true);
  assert.equal((await (await post(assigned.access,false)).json()).emailAlerts,false);
});
