import assert from "node:assert/strict";
import {mkdtempSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {DatabaseSync} from "node:sqlite";
import {test} from "node:test";
import {beginSignupOtp,consumeSignupOtp,signupOtpConfigured} from "../lib/signup-otp";

const dbPath=join(mkdtempSync(join(tmpdir(),"callswins-signup-code-")),"otp.sqlite");
process.env.CALLSWINS_SIGNUP_OTP_DB=dbPath;
process.env.CALLSWINS_SIGNUP_OTP_SECRET="local-test-secret-for-signup-otp-fixture-only";
const browserA="browser-session-A-123";
const browserB="browser-session-B-123";

test("codes are stored as proofs and only the original identity and browser can use one",async()=>{
  assert.equal(signupOtpConfigured(),true);
  const email="first@example.test";
  const phone="+919876540001";
  let code="";
  const id=await beginSignupOtp(email,"9876540001",async(number,delivered)=>{
    assert.equal(number,phone);
    assert.match(delivered,/^\d{6}$/);
    code=delivered;
  },browserA);
  assert.match(id,/^[a-zA-Z0-9_-]{32}$/);
  const db=new DatabaseSync(dbPath,{readOnly:true});
  const row=db.prepare("SELECT id,email,phone,session,code FROM signup_otp").get()!;
  db.close();
  for (const [stored,original] of [[row.id,id],[row.email,email],[row.phone,phone],[row.session,browserA],[row.code,code]]) {
    assert.match(String(stored),/^[a-f0-9]{64}$/);
    assert.notEqual(stored,original);
  }
  assert.equal(consumeSignupOtp("other@example.test",phone,id,code,browserA),false);
  assert.equal(consumeSignupOtp(email,"+919876540012",id,code,browserA),false);
  assert.equal(consumeSignupOtp(email,phone,id,code,browserB),false);
  assert.deepEqual(await Promise.all([0,1].map(()=>Promise.resolve().then(()=>consumeSignupOtp(" FIRST@example.test ",phone,id,code,browserA)))),[true,false]);
});

test("five wrong codes lock a challenge and a fresh send invalidates an older challenge",async t=>{
  let now=Date.now();
  t.mock.method(Date,"now",()=>now);
  const email="second@example.test";
  const phone="+919876540002";
  let code="";
  const send=async(_phone:string,next:string)=>{code=next;};
  const first=await beginSignupOtp(email,phone,send,browserA);
  const firstCode=code;
  const wrong=firstCode==="000000" ? "111111" : "000000";
  for (let n=0;n<5;n++) assert.equal(consumeSignupOtp(email,phone,first,wrong,browserA),false);
  assert.equal(consumeSignupOtp(email,phone,first,firstCode,browserA),false);
  await assert.rejects(beginSignupOtp(email,phone,send,browserB),{status:429});
  now+=46_000;
  const second=await beginSignupOtp(email,phone,send,browserA);
  const secondCode=code;
  now+=46_000;
  const third=await beginSignupOtp(email,phone,send,browserA);
  assert.equal(consumeSignupOtp(email,phone,second,secondCode,browserA),false);
  now+=46_000;
  await assert.rejects(beginSignupOtp("new@example.test",phone,send,browserB),{status:429});
  await assert.rejects(beginSignupOtp(email,"+919876540013",send,browserB),{status:429});
  assert.equal(consumeSignupOtp(email,phone,third,code,browserA),true);
});

test("an expired or rejected code cannot be used",async t=>{
  let now=Date.now();
  t.mock.method(Date,"now",()=>now);
  let code="";
  const email="third@example.test", phone="+919876540003";
  const id=await beginSignupOtp(email,phone,async(_number,delivered)=>{code=delivered;});
  now+=8*60_000+1;
  assert.equal(consumeSignupOtp(email,phone,id,code),false);
  await assert.rejects(beginSignupOtp(email,phone,async()=>{throw new Error("Carrier details");}),{status:503});
  await assert.rejects(beginSignupOtp(email,phone,async()=>{}),{status:429});
});

test("changing identity does not bypass the browser or overall send limits",async t=>{
  const now=Date.now()+60*60_000;
  t.mock.method(Date,"now",()=>now);
  const begin=(index:number,session?:string)=>beginSignupOtp(
    `signup-${index}@example.test`,`+91987654${String(index).padStart(4,"0")}`,async()=>{},session);
  for (let index=10;index<14;index++) await begin(index,browserB);
  await assert.rejects(begin(14,browserB),{status:429});
  for (let index=14;index<70;index++) await begin(index);
  await assert.rejects(begin(70),{status:429});
});
