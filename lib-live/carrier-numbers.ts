const indiaNumber=/^\+91\d{8,12}$/;

interface VobizNumber {
  e164?:string;
  phone_number?:string;
  number?:string;
  status?:string;
  capabilities?:{voice?:boolean};
  voice_enabled?:boolean;
  outbound_enabled?:boolean;
}

export async function listVobizCallerIds(authId:string, authToken:string, send:typeof fetch) {
  const url=new URL(`https://api.vobiz.ai/api/v1/Account/${encodeURIComponent(authId)}/numbers`);
  url.searchParams.set("include_subaccounts","false");
  url.searchParams.set("status","active");
  url.searchParams.set("per_page","100");
  const numbers=new Set<string>();
  const signal=AbortSignal.timeout(8000);

  for (let page=1;page<=10;page++) {
    url.searchParams.set("page",String(page));
    const response=await send(url,{headers:{"X-Auth-ID":authId,"X-Auth-Token":authToken},redirect:"error",signal});
    if (!response.ok) throw new Error("Could not load Vobiz numbers.");
    const data=await response.json() as {items?:VobizNumber[];pagination?:{has_more?:boolean};has_more?:boolean;total?:number;per_page?:number};
    if (!Array.isArray(data?.items)) throw new Error("Vobiz returned an invalid number list.");
    for (const line of data.items) {
      if (!line || line.status!=="active" || (line.capabilities?.voice!==true && line.voice_enabled!==true) || line.outbound_enabled===false) continue;
      const digits=String(line.e164 ?? line.phone_number ?? line.number ?? "").replace(/[\s().-]/g, "");
      const number=digits.startsWith("+") ? digits : "+"+digits;
      if (indiaNumber.test(number)) numbers.add(number);
    }
    const more=data.pagination?.has_more ?? data.has_more ?? (typeof data.total==="number" && page*(data.per_page || 100)<data.total);
    if (!more) return [...numbers].sort();
  }
  throw new Error("Vobiz returned too many pages of numbers.");
}
