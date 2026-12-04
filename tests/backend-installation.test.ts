import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { NextRequest } from "next/server";
import { POST as request } from "../app/api/requests/route";
import { mutate } from "../lib/domain";
import { sameSite } from "../lib/http";
import { localRegister, localUpdate, localWorkspace } from "../lib/local";

const dbPath=join(mkdtempSync(join(tmpdir(),"taalpost-installation-")),"workspace.sqlite");
process.env.TAALPOST_DB_PATH=dbPath;
process.env.SUPABASE_URL="";
process.env.SUPABASE_ANON_KEY="";
process.env.SUPABASE_PUBLISHABLE_KEY="";
process.env.SUPABASE_SECRET_KEY="";
process.env.SUPABASE_SERVICE_ROLE_KEY="";
process.env.TAALPOST_PUBLIC_ORIGIN="";

test("accepts the local browser host and rejects foreign origins",()=>{
  const same=new NextRequest("http://localhost:3299/api/auth/demo",{headers:{host:"127.0.0.1:3299",origin:"http://127.0.0.1:3299"}});
  assert.doesNotThrow(()=>sameSite(same));
  for(const origin of ["https://127.0.0.1:3299","http://localhost:3299","http://127.0.0.1:3288"]) {
    const foreign=new NextRequest("http://localhost:3299/api/auth/demo",{headers:{host:"127.0.0.1:3299",origin}});
    assert.throws(()=>sameSite(foreign),/origin/i);
  }
});

test("public inquiries are saved, idempotent and rate limited",async()=>{
  const app={id:randomUUID(),kind:"contact",name:"Test submitter",business:"Example Bank",email:"person@example.invalid",phone:"+12025550140",message:"Schedule a workflow review",teamSize:"1–10",industry:"Other",volume:"Under 1,000"};
  const submit=(data:object)=>request(new Request("http://localhost:3000/api/requests",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)}));
  assert.equal((await submit(app)).status,201);
  assert.equal((await submit(app)).status,200);
  assert.equal((await submit({...app,message:"A different workflow"})).status,409);
  for(let i=0;i<4;i++) assert.equal((await submit({...app,id:randomUUID()})).status,201);
  assert.equal((await submit({...app,id:randomUUID()})).status,429);
  assert.equal((await submit({...app,id:randomUUID(),email:"another@example.invalid"})).status,201);
});

test("a separate worker processes a stored campaign and preserves its completed state",async()=>{
  const {user}=await localRegister("worker@example.invalid","Queue operator");
  const initial=localUpdate(user.id,workspace=>{
    mutate(workspace,{type:"campaign.create",name:"Autonomous test queue",agentId:workspace.agents[0].id,contacts:[{name:"Demo record",phone:"+12025550133"}]});
    mutate(workspace,{type:"campaign.start",id:workspace.campaigns[0].id});
  });
  assert.equal(initial.campaigns[0].status,"running");
  const run=()=>promisify(execFile)(process.execPath,["--import","tsx","lib-extra/campaign-worker.ts","--once"],{env:{...process.env,TAALPOST_CAMPAIGN_WORKER:"1"},timeout:15000});
  await run();
  const result=localWorkspace(user.id);
  assert.equal(result.campaigns[0].status,"completed");
  assert.equal(result.calls[0].simulated,true);
  await run();
  assert.equal(localWorkspace(user.id).calls.length,1);
});
