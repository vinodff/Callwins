import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { GET } from "../app/api/live/usage/route";
import { localRegister, localUpdate } from "../lib/local";
import type { LiveCall } from "../lib/types";
import { parseLiveUsageDays, summarizeLiveUsage, type LiveUsageReport } from "../lib-live/usage";

process.env.TAALPOST_DB_PATH=join(mkdtempSync(join(tmpdir(),"callswins-usage-")),"workspace.sqlite");
for (const key of ["SUPABASE_URL","SUPABASE_PUBLISHABLE_KEY","SUPABASE_ANON_KEY","SUPABASE_SERVICE_ROLE_KEY","SUPABASE_SECRET_KEY"]) delete process.env[key];

function liveCall(overrides:Partial<LiveCall>={}):LiveCall {
  return {
    id:"call-1",agentId:"agent-1",agentName:"Agent Alice",language:"English",brief:"Private brief",name:"Private contact",
    phone:"+919999990123",createdAt:"2026-12-04T18:30:00Z",status:"completed",duration:24,
    transcript:[{speaker:"Contact",text:"Private conversation text"}],dispatchAttempt:"fixture",dispatchLeaseUntil:0,
    gatewayId:"gateway-1",gatewayProof:"fixture",...overrides,
  };
}

test("live usage includes calendar days in India, validates ranges, and omits private call fields",()=>{
  const now=new Date("2026-12-04T19:00:00Z");
  const knownCharge=liveCall({review:{outcome:"interested",summary:"Private review",nextStep:"Private notes"}});
  const data=[
    liveCall({createdAt:"2026-11-28T18:29:59Z",duration:900}),
    liveCall({createdAt:"invalid",duration:900}),
    liveCall({createdAt:"2026-12-04T19:00:01Z",duration:900}),
    liveCall({agentId:undefined as unknown as string,agentName:undefined as unknown as string,duration:900}),
    liveCall({id:"boundary",createdAt:"2026-11-28T18:30:00Z",agentName:"Before rename",status:"failed",duration:7}),
    liveCall({id:"prior-day",createdAt:"2026-12-04T18:29:59Z",agentId:"agent-2",agentName:"Agent Bob",status:"no-answer",duration:24}),
    liveCall({id:"unconfirmed",status:"unconfirmed",duration:0,gatewayId:undefined,gatewayProof:undefined}),
    knownCharge,
    knownCharge,
  ];
  const checked:string[]=[];
  const report=summarizeLiveUsage(data,7,call=>{
    checked.push(call.id);
    return call===knownCharge ? {currency:"INR",amountMinor:45} : undefined;
  },now);
  assert.deepEqual([report.startDate,report.endDate],["2026-11-29","2026-12-05"]);
  assert.equal(report.daily.length,7);
  assert.deepEqual(report.daily[0],{date:"2026-11-29",calls:1,completed:0,connectedSeconds:7});
  assert.deepEqual(report.daily.at(-2),{date:"2026-12-04",calls:1,completed:0,connectedSeconds:0});
  assert.deepEqual(report.daily.at(-1),{date:"2026-12-05",calls:2,completed:1,connectedSeconds:24});
  assert.deepEqual(report.totals,{calls:4,completed:1,connectedSeconds:31,coverage:{reported:1,eligible:3}});
  assert.deepEqual(report.carrierCharges,[{currency:"INR",amountMinor:45}]);
  assert.deepEqual(report.outcomes,[{outcome:"interested",count:1}]);
  assert.deepEqual(report.statuses,[{status:"unconfirmed",count:1},{status:"completed",count:1},{status:"failed",count:1},{status:"no-answer",count:1}]);
  assert.deepEqual(report.agents,[
    {agentId:"agent-1",agentName:"Agent Alice",calls:3,completed:1,connectedSeconds:31},
    {agentId:"agent-2",agentName:"Agent Bob",calls:1,completed:0,connectedSeconds:0},
  ]);
  assert.deepEqual(checked,["boundary","prior-day","call-1"]);
  assert.doesNotMatch(JSON.stringify(report),/Private|9999990123|gateway-|dispatch/i);
  assert.equal(parseLiveUsageDays(null),30);
  assert.equal(parseLiveUsageDays("90"),90);
  assert.throws(()=>parseLiveUsageDays("999"),/Choose a range/);
});

test("usage route requires a session and returns only the signed-in workspace's live totals",async()=>{
  const owner=await localRegister("usage-owner@example.test","Usage owner","test call password");
  const other=await localRegister("usage-other@example.test","Other workspace","test call password");
  localUpdate(owner.user.id,workspace=>{
    workspace.liveCalls=[liveCall({createdAt:new Date().toISOString(),gatewayId:undefined,gatewayProof:undefined})];
  });
  const request=(token?:string, query="?days=7")=>new NextRequest(`http://localhost/api/live/usage${query}`,{
    headers:token ? {cookie:`taalpost_access=${token}`} : {},
  });
  assert.equal((await GET(request())).status,401);
  assert.equal((await GET(request(owner.access,"?days=90.5"))).status,400);
  const response=await GET(request(owner.access));
  assert.equal(response.status,200);
  assert.match(response.headers.get("cache-control") ?? "",/no-store/);
  const report=await response.json() as LiveUsageReport;
  assert.equal(report.totals.calls,1);
  assert.equal(report.totals.connectedSeconds,24);
  assert.doesNotMatch(JSON.stringify(report),/Private conversation text|Private contact|9999990123/);
  const otherReport=await (await GET(request(other.access))).json() as LiveUsageReport;
  assert.equal(otherReport.totals.calls,0);
  assert.deepEqual(otherReport.agents,[]);
});
