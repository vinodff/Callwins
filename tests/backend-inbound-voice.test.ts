import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { POST as inbound } from "../app/api/inbound/[...step]/route";
import { GET as workspace } from "../app/api/workspace/route";
import { ApiError, mutate } from "../lib/domain";
import { localRegister, localUpdate } from "../lib/local";
import type { ShopProfile, Workspace } from "../lib/types";
import { handleInboundVoice } from "../lib-live/inbound-voice";

const config = { origin: "https://shop.example.test", token: "fixture-token" };
const destination = "+911100000101";
const caller = "+919000007651";
const example = { CallUUID: "fixture-call", Direction: "inbound", From: caller, To: destination };
const base = config.origin + "/api/inbound/";
type Fields = Record<string, string>;
type Store = Parameters<typeof handleInboundVoice>[2];

function delivery(path: string, values: Fields) {
  const pairs = Object.keys(values).sort().map(key => key + "=" + values[key]).join("&");
  // Sign the configured public URL as the carrier would, not the internal reverse proxy address.
  return new Request("http://127.0.0.1/api/inbound/" + path, {
    method: "POST", body: new URLSearchParams(values),
    headers: {
      "X-Vobiz-Signature-V3-Nonce": "fixture-nonce",
      "X-Vobiz-Signature-V3": createHmac("sha256", config.token).update(base + path + ".fixture-nonce").digest("base64"),
      "X-Vobiz-Signature": createHmac("sha1", config.token).update(base + path + pairs).digest("base64"),
    },
  });
}

function fixture(language: ShopProfile["language"] = "English", hindiEnabled = false) {
  const shop = { ownerId: "owner", name: "Sam & Ravi", destination, shopNumber: "+911100000102", language };
  const saved: Parameters<Store["saveInboundRequest"]>[0][] = [];
  const bound = new Set<string>();
  const store: Store = {
    async getInboundShop(to, id) {
      if (to !== shop.destination) return null;
      bound.add(id);
      return shop;
    },
    async findBoundInboundShop(id) { return bound.has(id) ? shop : null; },
    async saveInboundRequest(input) { saved.push(input); return { permissionToCall: input.callbackRequested === true }; },
  };
  async function post(path: string, values: Fields, change?: (req: Request) => void) {
    const request = delivery(path, values);
    change?.(request);
    const response = await handleInboundVoice(request, path.split("/"), store, {...config,hindiEnabled});
    return { status: response.status, xml: await response.text() };
  }
  return { shop, post, saved, store };
}

function action(xml: string, step: "need" | "callback") {
  const pathname = new RegExp('action="' + base + '(' + step + '/[.\\w-]+)"').exec(xml)?.[1];
  assert.ok(pathname, "missing " + step + " action");
  return pathname;
}

test("forwarded call saves the caller's words first and requests a callback only after a separate number confirmation", async () => {
  const { post, saved } = fixture();
  const answer = await post("answer", example);
  assert.equal(answer.status, 200);
  assert.match(answer.xml, /Sam &amp; Ravi/);
  assert.match(answer.xml, /inputType="dtmf speech" log="false"/);
  assert.doesNotMatch(answer.xml, /<Record|callback\/.*\+91/);
  assert.equal(saved.length, 0);
  const need = await post(action(answer.xml, "need"), { ...example, Speech: "Can you fix my mixer today?", InputType: "speech" });
  assert.match(need.xml, /number ending in 7, 6, 5, 1/);
  assert.match(need.xml, /inputType="dtmf" log="false"/);
  assert.equal(saved[0].need, "Can you fix my mixer today?");
  assert.equal(saved[0].caller, undefined);
  const confirm = await post(action(need.xml, "callback"), { ...example, InputType: "dtmf", Digits: "1" });
  assert.match(confirm.xml, /asked the shop/);
  assert.deepEqual(saved[1], { ownerId: "owner", destination, callId: example.CallUUID, caller, callbackRequested: true });
  await post("hangup", { CallUUID: example.CallUUID, CallStatus: "completed" });
  assert.deepEqual(saved[2], { ownerId: "owner", destination, callId: example.CallUUID });
});

test("callback-only callers can skip speech, and silence and a declined prompt never grant consent", async () => {
  const { post, saved, store } = fixture();
  const answer = await post("answer", example);
  await post(action(answer.xml, "need"), { ...example, InputType: "speech", Speech: "NOINPUT" });
  const need = await post(action(answer.xml, "need"), { ...example, Digits: "1", InputType: "dtmf" });
  const callback = action(need.xml, "callback");
  for (const digits of ["", "2"]) await post(callback, { ...example, Digits: digits, InputType: "dtmf" });
  assert.equal(saved.length, 0);
  store.saveInboundRequest = async () => ({ permissionToCall: false });
  const optedOut = await post(callback, { ...example, Digits: "1", InputType: "dtmf" });
  assert.match(optedOut.xml, /unavailable/);
});

test("a Hindi call keeps its greeting, recognition, consent and goodbye in Hindi even if the shop edits its language", async () => {
  const { shop, post, saved } = fixture("Hindi", true);
  const answer = await post("answer", example);
  assert.match(answer.xml, /<Speak language="hi-IN">नमस्ते, आपने Sam &amp; Ravi/);
  assert.match(answer.xml, /<Gather inputType="dtmf speech" log="false" language="hi-IN"/);
  assert.match(answer.xml, /एआई असिस्टेंट/);
  shop.language = "English";
  const message = "कल शाम तक मिक्सर ठीक हो जाएगा क्या?";
  const need = await post(action(answer.xml, "need"), { ...example, InputType:"speech", Speech:message });
  assert.equal(saved[0].need,message);
  assert.match(need.xml,/मैसेज नोट कर लिया/);
  assert.match(need.xml,/सात, छह, पाँच, एक/);
  assert.doesNotMatch(need.xml,/en-IN/);
  assert.equal(saved[0].callbackRequested,undefined);
  const callback = action(need.xml, "callback");
  const decline = await post(callback,{...example,Digits:"2",InputType:"dtmf"});
  assert.match(decline.xml,/शुक्रिया/);
  assert.equal(saved.length,1);
  const confirm = await post(callback,{...example,Digits:"1",InputType:"dtmf"});
  assert.match(confirm.xml,/टीम को बता दिया/);
  assert.equal(saved[1].callbackRequested,true);
});

test("Telugu and shops without verified Hindi recognition get clear English message instructions", async () => {
  for (const {language,hindiEnabled} of [{language:"Telugu",hindiEnabled:true},{language:"Hindi",hindiEnabled:false}] as const) {
    const {post,saved} = fixture(language,hindiEnabled);
    const answer = await post("answer",example);
    assert.match(answer.xml,/language="en-IN"/);
    assert.match(answer.xml,/message in English/);
    assert.doesNotMatch(answer.xml,/te-IN|hi-IN/);
    await post(action(answer.xml,"need"),{...example,InputType:"speech",Speech:"I'd like to ask about delivery today."});
    assert.equal(saved[0].need,"I'd like to ask about delivery today.");
  }
});

test("a Gather callback missing the caller number can save speech but never grants a callback", async () => {
  const { post, saved } = fixture();
  const answer = await post("answer", example);
  const sparse = { CallUUID: example.CallUUID };
  const result = await post(action(answer.xml, "need"), { ...sparse, Speech: "Is the blue bag still available?" });
  assert.equal(result.status, 200);
  assert.doesNotMatch(result.xml, /ending in/);
  await post(action(answer.xml, "callback"), { ...sparse, Digits: "1", InputType: "dtmf" });
  assert.equal(saved.length, 1);
  assert.equal(saved[0].need, "Is the blue bag still available?");
  assert.equal(saved[0].caller, undefined);
});

test("a private, shop or forwarding number is never offered as a return number, including on later steps", async () => {
  for (const from of ["Anonymous", destination, "+911100000102", "diverted"]) {
    const { post, saved } = fixture();
    const leg = { ...example, From: from === "diverted" ? caller : from };
    const fields: Fields = from === "diverted" ? { ...leg, Diversion: "<sip:" + caller + "@carrier.test>" } : leg;
    const answer = await post("answer", fields);
    assert.match(answer.xml, /number isn&apos;t showing/);
    const note = await post(action(answer.xml, "need"), { ...leg, Speech: "Please keep a green bag aside.", InputType: "speech" });
    assert.equal(note.status, 200);
    assert.doesNotMatch(note.xml, /inputType="dtmf"/);
    assert.equal(saved[0].caller, undefined);
  }
});

test("only signed incoming legs can pin a call, and later deliveries stay with the original shop, caller and call", async () => {
  const { post, saved, shop } = fixture();
  for (const header of ["X-Vobiz-Signature", "X-Vobiz-Signature-V3-Nonce", "X-Vobiz-Signature-V3"]) {
    assert.equal((await post("answer", example, req => req.headers.delete(header))).status, 403);
  }
  const outbound = await post("answer", { ...example, Direction: "outbound" });
  assert.doesNotMatch(outbound.xml, /<Gather/);
  const earlyHangup = await post("hangup", { CallUUID: example.CallUUID });
  assert.equal(earlyHangup.status, 503);
  const answer = await post("answer", example);
  const callback = action(answer.xml, "callback");
  assert.equal((await post(callback, { ...example, From: "+919000007652", Digits: "1" })).status, 403);
  assert.equal((await post(callback, { ...example, To: "+911100000102", Digits: "1" })).status, 403);
  await post("answer", { ...example, CallUUID: "other-call" });
  assert.equal((await post(callback, { ...example, CallUUID: "other-call", Digits: "1" })).status, 403);
  shop.ownerId = "other-owner";
  assert.equal((await post(callback, { ...example, Digits: "1" })).status, 403);
  assert.equal(saved.length, 0);
});

test("a permanently retired shop number acknowledges delayed hangups without saving or requesting another retry", async () => {
  const { post, saved, store } = fixture();
  store.findBoundInboundShop = async () => { throw new ApiError("The shop assignment ended.", 410); };
  assert.equal((await post("hangup", { CallUUID: example.CallUUID })).status, 200);
  assert.equal(saved.length, 0);
});

test("a temporary storage failure leaves the carrier able to retry and promises no saved request", async () => {
  const { post, store } = fixture();
  const answer = await post("answer", example);
  store.saveInboundRequest = async () => { throw Error("database unavailable"); };
  const result = await post(action(answer.xml, "need"), { ...example, InputType: "speech", Speech: "Do you deliver?" });
  assert.equal(result.status, 503);
  assert.doesNotMatch(result.xml, /saved/);
});

test("carrier route delivers one permissioned callback and owner alert to the assigned shop's workspace", async () => {
  const envKeys = ["SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY",
    "SUPABASE_SERVICE_ROLE_KEY", "TAALPOST_DB_PATH", "TAALPOST_PUBLIC_ORIGIN", "VOBIZ_AUTH_TOKEN", "CALLSWINS_INBOUND_ROUTES"];
  const original = envKeys.map(key => [key, process.env[key]] as const);
  try {
    for (const key of envKeys) delete process.env[key];
    process.env.TAALPOST_DB_PATH = join(mkdtempSync(join(tmpdir(), "callswins-forwarded-")), "test.sqlite");
    process.env.TAALPOST_PUBLIC_ORIGIN = config.origin;
    process.env.VOBIZ_AUTH_TOKEN = config.token;
    const owner = await localRegister("owner@example.test", "Shop owner", "test shop password");
    const other = await localRegister("neighbor@example.test", "Nearby shop", "test shop password");
    localUpdate(owner.user.id, state => mutate(state, { type: "shop.save", shop: {
      name: "Sam & Ravi", language: "English", kind: "repair", hours: "9 am to 5 pm", address: "", services: "", priceNotes: "",
    } }));
    process.env.CALLSWINS_INBOUND_ROUTES = JSON.stringify({ [destination]: { ownerId: owner.user.id, shopNumber: "+911100000102" } });
    async function post(path: string, values: Fields) {
      const response = await inbound(delivery(path, values), { params: Promise.resolve({ step: path.split("/") }) });
      assert.equal(response.status, 200);
      return response.text();
    }
    const answer = await post("answer", example);
    const need = action(answer, "need");
    await post("hangup", { CallUUID: example.CallUUID });
    const speech = { ...example, InputType: "speech", Digits: "", Speech: "Can you repair a mixer today?", SpeechConfidenceScore: "0.95" };
    const saved = await post(need, speech);
    await post(need, speech);
    const callback = action(saved, "callback");
    const confirm = { ...example, InputType: "dtmf", Digits: "1", Speech: "" };
    await post(callback, confirm);
    await post(callback, confirm);
    await post("hangup", { CallUUID: example.CallUUID });
    async function requests(access: string) {
      const response = await workspace(new NextRequest(config.origin + "/api/workspace", { headers: { Cookie: "taalpost_access=" + access } }));
      assert.equal(response.status, 200);
      return (await response.json() as Workspace).shopRequests || [];
    }
    const rows = await requests(owner.access);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].source, "missed-call");
    assert.equal(rows[0].request, speech.Speech);
    assert.equal(rows[0].phone, caller);
    assert.equal(rows[0].permissionToCall, true);
    assert.equal(rows[0].permissionToMessage, false);
    assert.ok(rows[0].ownerAlertAt);
    assert.equal((await requests(other.access)).length, 0);
  } finally {
    for (const [key, value] of original) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
