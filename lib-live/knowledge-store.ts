import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { prepareDatabaseFile } from "../lib/database-file";
import { ApiError } from "../lib/domain";
import { remoteMode, remoteAdminRequest } from "../lib/remote";
import { commercial, emptyKnowledge, type Knowledge } from "./knowledge-policy";

const table="/rest/v1/callwins_knowledge";
const stale=()=>new ApiError("Knowledge changed. Refresh before saving or reviewing.",409);
const unavailable=()=>new ApiError("Knowledge is unavailable. Check the migration, service credentials and connection.",503);
export function knowledgeEnabled() {
  return !remoteMode() || process.env.CALLWINS_KNOWLEDGE_ENABLED==="true";
}
function validateScope(owner:string,agent:string) {
  if (!/^[a-zA-Z0-9_-]{1,96}$/.test(owner) || !/^[a-zA-Z0-9_-]{1,96}$/.test(agent)) throw new ApiError("Invalid knowledge scope.");
  if (!knowledgeEnabled()) throw new ApiError("Configure the knowledge migration and enable knowledge on the app and voice gateway.",503);
  return "owner=eq."+encodeURIComponent(owner)+"&agent=eq."+encodeURIComponent(agent);
}

function local<T>(callback:(db:DatabaseSync)=>T) {
  const path=resolve(/* turbopackIgnore: true */ process.env.TAALPOST_DB_PATH||".taalpost/workspace.sqlite");
  prepareDatabaseFile(path);
  const db=new DatabaseSync(path);
  try {
    db.exec("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=1000; "+
      "CREATE TABLE IF NOT EXISTS callwins_knowledge(owner TEXT NOT NULL REFERENCES workspaces(owner) ON DELETE CASCADE, "+
      "agent TEXT NOT NULL, revision INTEGER NOT NULL, data TEXT NOT NULL, next_sync TEXT, PRIMARY KEY(owner,agent));"+
      "CREATE INDEX IF NOT EXISTS callwins_knowledge_due ON callwins_knowledge(next_sync) WHERE next_sync IS NOT NULL");
    return callback(db);
  } finally { db.close(); }
}

// The wire representation for live calls contains no old documents, pending
// evidence, raw commercial text or audit records. Never write it back as a source.
function projection(k:Knowledge):Knowledge {
  const active={...emptyKnowledge(),revision:k.revision,approved:k.approved};
  for (const topic of commercial) if (k.pending[topic]) active.pending[topic]={before:[],after:[]};
  active.documents=k.documents.map(doc=>({...doc,review:{}}));
  return active;
}

export async function readKnowledge(owner:string,agent:string,live=false):Promise<Knowledge> {
  const filter=validateScope(owner,agent);
  let row:{owner:string;agent:string;data:Knowledge;revision:number}|undefined;
  if (remoteMode()) {
    const column=live?"data:data->runtime":"data";
    const res=await remoteAdminRequest(table+"?select=owner,agent,revision,"+column+"&"+filter,"GET");
    if (!res.ok) throw unavailable();
    const records=await res.json();
    if (!Array.isArray(records) || records.length>1) throw unavailable();
    row=records[0];
  } else {
    const result=local(db=>db.prepare("SELECT data,revision FROM callwins_knowledge WHERE owner=? AND agent=?").get(owner,agent));
    if (result) row={owner,agent,data:JSON.parse(String(result.data)),revision:Number(result.revision)};
  }
  if (row===undefined) return emptyKnowledge();
  if (!row || row.owner!==owner || row.agent!==agent || !row.data || !Number.isSafeInteger(row.revision) ||
      row.revision!==row.data.revision || !Array.isArray(row.data.documents) || !row.data.approved || !row.data.pending) throw unavailable();
  const result=row.data as Knowledge & {runtime?:Knowledge};
  delete result.runtime;
  return result;
}

// The same revision covers all sources and all reviews. A website sync cannot
// overwrite another tab's approval, and a review can never approve a new diff.
export async function saveKnowledge(owner:string,agent:string,k:Knowledge):Promise<Knowledge> {
  const filter=validateScope(owner,agent);
  const data={...k,revision:k.revision+1};
  const times=data.documents.filter(d=>d.kind==="website").map(d=>d.attempted??d.checked);
  const day=86_400_000;
  const next=times.length ? new Date((Math.floor(Math.min(...times)/day)+1)*day).toISOString() : null;
  const row={revision:data.revision,data,next_sync:next};
  if (remoteMode()) {
    const hosted={...row,data:{...data,runtime:projection(data)}};
    const response=k.revision===0 ?
      await remoteAdminRequest(table+"?select=revision","POST",{owner,agent,...hosted},true) :
      await remoteAdminRequest(table+"?select=revision&"+filter+"&revision=eq."+k.revision,"PATCH",hosted,true);
    if (response.status===409) throw stale();
    if (!response.ok) throw unavailable();
    const saved=await response.json();
    if (!Array.isArray(saved)||saved[0]?.revision!==data.revision) throw stale();
  } else {
    const changed=local(db=>k.revision===0 ?
      db.prepare("INSERT OR IGNORE INTO callwins_knowledge(owner,agent,revision,data,next_sync) VALUES(?,?,?,?,?)")
        .run(owner,agent,data.revision,JSON.stringify(data),next).changes :
      db.prepare("UPDATE callwins_knowledge SET revision=?,data=?,next_sync=? WHERE owner=? AND agent=? AND revision=?")
        .run(data.revision,JSON.stringify(data),next,owner,agent,k.revision).changes);
    if (!changed) throw stale();
  }
  return data;
}

export async function dueKnowledge(now=Date.now()):Promise<Array<{owner:string;agent:string}>> {
  if (!knowledgeEnabled()) return [];
  const cutoff=new Date(now).toISOString();
  if (remoteMode()) {
    const res=await remoteAdminRequest(table+"?select=owner,agent&next_sync=lte."+encodeURIComponent(cutoff)+"&order=next_sync.asc&limit=20","GET");
    if (!res.ok) throw unavailable();
    return res.json();
  }
  return local(db=>db.prepare("SELECT owner,agent FROM callwins_knowledge WHERE next_sync<=? ORDER BY next_sync LIMIT 20")
    .all(cutoff).map(row=>({owner:String(row.owner),agent:String(row.agent)})));
}
