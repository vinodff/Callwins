import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as sleep } from "node:timers/promises";
import { mutate } from "../lib/domain";
import { localUpdate } from "../lib/local";
import { remoteMode, remoteUpdate } from "../lib/remote";
import type { Workspace } from "../lib/types";

for(const file of [".env.local",".env"]) {
  if(existsSync(file)) process.loadEnvFile(file);
}
const interval=2000;
const oneRun=process.argv.includes("--once");
const stop=new AbortController();
process.on("SIGINT",()=>stop.abort());
process.on("SIGTERM",()=>stop.abort());
const origin=process.env.SUPABASE_URL;
const serviceKey=process.env.SUPABASE_SERVICE_ROLE_KEY;
const dbPath=process.env.TAALPOST_DB_PATH || ".taalpost/workspace.sqlite";

function runCampaigns(workspace:Workspace) {
  const now=new Date();
  const india=new Date(now.getTime()+19_800_000);
  const hour=india.getUTCHours();
  const day=india.getUTCDay();
  const date=india.toISOString().slice(0,10);
  let changed=false;
  for(const campaign of workspace.campaigns) {
    if(campaign.status!=="running" || hour<campaign.startHour || hour>=campaign.endHour ||
      (campaign.days && !campaign.days.includes(day)) || campaign.holidays?.includes(date) ||
      (!campaign.pending.length && campaign.retrySchedule?.length && campaign.retrySchedule.every(retry=>retry.dueAt>now.toISOString()))) continue;
    mutate(workspace,{type:"campaign.step",id:campaign.id});
    changed=true;
  }
  if(!changed) return false as const;
}

function localOwners():string[] {
  if(!existsSync(dbPath)) return [];
  const db=new DatabaseSync(dbPath,{readOnly:true});
  try {
    db.exec("PRAGMA busy_timeout=4000");
    if(!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='workspaces'").get()) return [];
    return db.prepare(`
      SELECT owner FROM workspaces WHERE EXISTS (
        SELECT 1 FROM json_each(data,'$.campaigns')
        WHERE json_extract(value,'$.status')='running'
      )
    `).all().map(row=>String(row.owner));
  } finally { db.close(); }
}

async function remoteOwners(offset:number):Promise<string[]> {
  const url=new URL("/rest/v1/rpc/taalpost_running_workspaces",origin);
  const response=await fetch(url,{
    method:"POST",
    headers:{apikey:serviceKey!,Authorization:"Bearer "+serviceKey,"Content-Type":"application/json"},
    body:JSON.stringify({batch_offset:offset}),
    signal:AbortSignal.timeout(8000),
    redirect:"error",
  });
  if(!response.ok) throw new Error("Could not list running workspaces.");
  const found=await response.json() as {owner:string}[];
  return found.map(row=>row.owner);
}

async function tick(hosted:boolean) {
  let bad=0;
  const owners=hosted ? await remoteOwners(0) : localOwners();
  if(hosted) {
    for(let offset=owners.length; offset && offset%1000===0;) {
      const batch=await remoteOwners(offset);
      owners.push(...batch);
      if(batch.length<1000) break;
      offset+=batch.length;
    }
  }
  for(const owner of owners) {
    try {
      if(hosted) await remoteUpdate(owner,serviceKey!,runCampaigns,undefined,serviceKey);
      else localUpdate(owner,runCampaigns);
    } catch { bad++; }
  }
  if(bad) throw new Error(`Campaign processing failed in ${bad} workspace(s). Retrying at the next tick.`);
}

async function run() {
  const hosted=remoteMode();
  if(hosted && !serviceKey) throw new Error("Set SUPABASE_SERVICE_ROLE_KEY for the hosted campaign worker.");
  if(process.env.TAALPOST_CAMPAIGN_WORKER!=="1") throw new Error("Set TAALPOST_CAMPAIGN_WORKER=1 for both the app and this worker.");
  if(!oneRun) console.log("Processing simulated campaigns.");
  do {
    try { await tick(hosted); }
    catch(error) {
      if(oneRun) throw error;
      console.error(error instanceof Error ? error.message : "Campaign worker error.");
    }
    if(!oneRun && !stop.signal.aborted) await sleep(interval,undefined,{signal:stop.signal}).catch(()=>{});
  } while(!oneRun && !stop.signal.aborted);
}
void run().catch(error=>{
  console.error(error instanceof Error ? error.message : "Campaign worker error.");
  process.exitCode=1;
});
