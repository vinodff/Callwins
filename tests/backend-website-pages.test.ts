import assert from "node:assert/strict";
import test from "node:test";
import { isPublicWebsiteAddress, readPublicWebsite, websiteUrl } from "../lib/website-pages";

test("shop import normalizes public URLs and keeps redirects within the requested scheme policy", () => {
  const url=websiteUrl("shop.example.com/services#pricing");
  assert.equal(url.href,"https://shop.example.com/services");
  assert.equal(websiteUrl("contact",url).href,"https://shop.example.com/contact");
  assert.equal(websiteUrl("https://www.example.com/",websiteUrl("http://example.com/")).href,"https://www.example.com/");
  assert.throws(()=>websiteUrl("http://shop.example.com/",url),/public website/);
  for (const value of ["file:///catalog","https://shop.example.com:4444/","https://member:secret@shop.example.com/","http://localhost/info","https://127.0.0.1/","https://[::1]/"]) {
    assert.throws(()=>websiteUrl(value),/public website/);
  }
});

test("only global destinations pass website address validation", () => {
  for (const address of ["0.0.0.0","10.2.3.4","100.64.0.8","127.0.0.1","169.254.169.254","172.31.255.254","192.0.2.1","192.168.0.2","198.18.0.1","198.51.100.1","203.0.113.1","224.0.0.1","255.255.255.255","::1","::ffff:192.168.0.1","fc00::2","fe80::1","2001:db8::1","2002::1","3fff::1","ff00::1"]) {
    assert.equal(isPublicWebsiteAddress(address),false,address);
  }
  assert.equal(isPublicWebsiteAddress("8.8.8.8"),true);
  assert.equal(isPublicWebsiteAddress("2606:4700:4700::1111"),true);
  assert.equal(isPublicWebsiteAddress("8.8.8.8",6),false);
});

test("an additional page on a different origin is rejected before DNS", async () => {
  await assert.rejects(readPublicWebsite("https://shop-two.example.com/services",{sameOrigin:"https://shop-one.example.com"}),/outside the business website/);
});
