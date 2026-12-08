import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { receiveShopCall } from "../lib-live/inbound-edge";

test("the edge receiver checks the carrier's public URL when its gateway strips the prefix", async () => {
  process.env.SUPABASE_URL="https://example-project.supabase.co";
  process.env.VOBIZ_AUTH_TOKEN="fixture-token";
  process.env.CALLSWINS_INBOUND_ROUTES="{}";
  delete process.env.CALLSWINS_INBOUND_CALLBACK_BASE;
  const token=process.env.VOBIZ_AUTH_TOKEN;
  const publicURL=process.env.SUPABASE_URL+"/functions/v1/shop-incoming/answer";
  const body=new URLSearchParams({CallUUID:"sample-edge-check",Direction:"inbound",To:"+12025550155"});
  const nonce="sample-001";
  function request(path:string, signed:string) {
    const fields=Array.from(body.entries()).map(([key,value])=>key+"="+value).join("&");
    return new Request("http://internal.invalid"+path,{method:"POST",body,headers:{
      "X-Vobiz-Signature":createHmac("sha1",token).update(signed+fields).digest("base64"),
      "X-Vobiz-Signature-V3":createHmac("sha256",token).update(signed+"."+nonce).digest("base64"),
      "X-Vobiz-Signature-V3-Nonce":nonce,
    }});
  }
  for (const mount of ["/shop-incoming/answer","/functions/v1/shop-incoming/answer"]) {
    const result=await receiveShopCall(request(mount,publicURL));
    assert.equal(result.status,200);
    assert.match(await result.text(),/shop is unavailable/);
  }
  assert.equal((await receiveShopCall(request("/shop-incoming/answer","http://internal.invalid/shop-incoming/answer"))).status,403);
  assert.equal((await receiveShopCall(request("/wrong/answer",publicURL))).status,404);
});
