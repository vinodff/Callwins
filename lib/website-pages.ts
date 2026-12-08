import { lookup } from "node:dns/promises";
import type { LookupAddress } from "node:dns";
import { request as requestHttp, type IncomingMessage, type RequestOptions } from "node:http";
import { request as requestHttps } from "node:https";
import { BlockList, isIP } from "node:net";
import { ApiError } from "./domain";

const publicOnly = "Enter a public website address.";
const maxBytes = 600_000;
const deadline = 8_000;
const redirectStatuses = new Set([301,302,303,307,308]);
const reservedV4 = new BlockList();
const publicV6 = new BlockList();
const reservedV6 = new BlockList();

// Reject all local, documentation, shared, multicast and other special-purpose ranges.
for (const [address,prefix] of [
  ["0.0.0.0",8],["10.0.0.0",8],["100.64.0.0",10],["127.0.0.0",8],["169.254.0.0",16],["172.16.0.0",12],
  ["192.0.0.0",24],["192.0.2.0",24],["192.88.99.0",24],["192.168.0.0",16],["198.18.0.0",15],["198.51.100.0",24],
  ["203.0.113.0",24],["224.0.0.0",4],["240.0.0.0",4],
] as const) reservedV4.addSubnet(address,prefix,"ipv4");
reservedV4.addAddress("168.63.129.16","ipv4"); // Azure host services.
publicV6.addSubnet("2000::",3,"ipv6");
for (const [address,prefix] of [["2001::",23],["2001:db8::",32],["2002::",16],["3fff::",20]] as const)
  reservedV6.addSubnet(address,prefix,"ipv6");

export function isPublicWebsiteAddress(address: string, family = isIP(address)) {
  if (isIP(address)!==family) return false;
  if (family===4) return !reservedV4.check(address,"ipv4");
  return family===6 && publicV6.check(address,"ipv6") && !reservedV6.check(address,"ipv6");
}

const dnsName = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;

export function websiteUrl(value:string,base?:URL) {
  if (typeof value!=="string" || value.trim().length>2048 || !value.trim() || /[\\\x00-\x20\x7f]/.test(value.trim()))
    throw new ApiError(publicOnly);
  const input = value.trim();
  let url:URL;
  try { url = base ? new URL(input,base) : new URL(input.includes("://") ? input : "https://"+input); }
  catch { throw new ApiError(publicOnly); }
  if (!["http:","https:"].includes(url.protocol) || url.username || url.password || url.port ||
      url.hostname.length>253 || !dnsName.test(url.hostname) || isIP(url.hostname) ||
      /\.(?:local|localhost|internal|test|invalid|example|onion)$/i.test(url.hostname) ||
      (base?.protocol==="https:" && url.protocol==="http:")) {
    throw new ApiError(publicOnly);
  }
  url.hash="";
  return url;
}

function boundedLookup(hostname:string,signal:AbortSignal) {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<LookupAddress[]>((resolve,reject)=>{
    const abort=()=>reject(signal.reason);
    signal.addEventListener("abort",abort,{once:true});
    void lookup(hostname,{all:true,order:"ipv4first"}).then(resolve,reject)
      .finally(()=>signal.removeEventListener("abort",abort));
  });
}

async function connect(url:URL,signal:AbortSignal) {
  const addresses = await boundedLookup(url.hostname,signal);
  const pinned=addresses.find(({address,family})=>isPublicWebsiteAddress(address,family));
  if (!pinned) throw new ApiError("This website does not resolve to a public address.");
  // Ignore invalid DNS answers and connect only to this validated address, with no fallback lookup.
  // Keep the original HTTP Host and TLS hostname.
  const options:RequestOptions = {
    agent:false,
    family:pinned.family,
    lookup:(_name,{all},callback)=>all ? callback(null,[pinned]) : callback(null,pinned.address,pinned.family),
    signal,
    headers:{"Accept":"text/html,application/xhtml+xml","Accept-Encoding":"identity","User-Agent":"CallsWinsWebsiteImport/1.0"},
  };
  return new Promise<IncomingMessage>((resolve,reject)=>{
    const client=url.protocol==="https:" ? requestHttps(url,{...options,rejectUnauthorized:true},resolve) : requestHttp(url,options,resolve);
    client.once("error",reject);
    client.end();
  });
}

async function readHtml(response:IncomingMessage) {
  const status=response.statusCode ?? 0;
  const media=response.headers["content-type"] ?? "";
  const encoding=response.headers["content-encoding"]?.toLowerCase() ?? "identity";
  if (status<200 || status>=300 || !/^\s*(?:text\/html|application\/xhtml\+xml)\s*(?:;|$)/i.test(media) || encoding!=="identity") {
    response.destroy();
    throw new ApiError("That page did not return a readable public website.");
  }
  if (Number(response.headers["content-length"])>maxBytes) {
    response.destroy();
    throw new ApiError("That page is too large. Try a smaller About or Services page.");
  }
  const chunks:Buffer[]=[];
  let bytes=0;
  for await (const chunk of response as AsyncIterable<Buffer>) {
    bytes+=chunk.length;
    if (bytes>maxBytes) {
      response.destroy();
      throw new ApiError("That page is too large. Try a smaller About or Services page.");
    }
    chunks.push(chunk);
  }
  const charset=/\bcharset\s*=\s*["']?([\w-]+)/i.exec(media)?.[1];
  let decoder=new TextDecoder();
  if (charset) {
    try { decoder=new TextDecoder(charset); } catch { /* Fall back to UTF-8 for unknown charsets. */ }
  }
  return decoder.decode(Buffer.concat(chunks,bytes));
}

export async function readPublicWebsite(value:string, options:{sameOrigin?:string;signal?:AbortSignal} = {}) {
  let url=websiteUrl(value);
  const signal=AbortSignal.any([AbortSignal.timeout(deadline),...(options.signal ? [options.signal] : [])]);
  try {
    for (let hop=0;hop<4;hop++) {
      if (options.sameOrigin && url.origin!==options.sameOrigin) throw new ApiError("That page is outside the business website.");
      const response=await connect(url,signal);
      if (!redirectStatuses.has(response.statusCode ?? 0)) return {url:url.href,html:await readHtml(response)};
      const target=response.headers.location;
      response.destroy();
      if (!target) throw new ApiError("That website redirects to an unavailable page.");
      url=websiteUrl(target,url);
    }
    throw new ApiError("That website redirected too many times. Try the final page address.");
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError("Could not read that website. Try its public About, Services or Pricing page.",422);
  }
}
