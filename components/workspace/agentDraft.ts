import { languages, type Language } from "../../lib/types";

type AgentDraft = {brief:string;language:Language;voice?:string};
const sessionKey="callswins.agent-draft";
const confirmationPrefix="callswins.confirming-agent-draft:";
const draftPath="/workspace/agents?draft=1";
export const propertyPresetPath="/workspace/agents?property=1";

function confirmationKey(email:string) {
  return confirmationPrefix+email.trim().toLowerCase();
}

function parseDraft(value:unknown):AgentDraft | null {
  if (!value || typeof value!=="object") return null;
  const {brief,language,voice}=value as Partial<AgentDraft>;
  if (typeof brief!=="string" || !brief.trim() || brief.length>4000 || !language || !languages.includes(language)) return null;
  return {brief,language,voice:typeof voice==="string" ? voice.slice(0,80) : undefined};
}

function readDraft(email?:string) {
  try {
    const saved=JSON.parse(sessionStorage.getItem(sessionKey) || "null") as {forEmail?:string} | null;
    if (saved?.forEmail!==undefined && saved.forEmail!==email?.trim().toLowerCase()) return null;
    return parseDraft(saved);
  }
  catch {return null;}
}

export function hasAgentDraft(email?:string) {
  return readDraft(email)!==null;
}

export function saveAgentDraft(value:unknown,forEmail?:string) {
  const draft=parseDraft(value);
  if (!draft) return false;
  try {sessionStorage.setItem(sessionKey,JSON.stringify({...draft,forEmail:forEmail?.trim().toLowerCase()}));return true;}
  catch {return false;}
}

export function takeAgentDraft(email?:string) {
  const draft=readDraft(email);
  if (draft) try {sessionStorage.removeItem(sessionKey);} catch { /* Storage is optional. */ }
  return draft;
}

export function saveDraftForConfirmation(email:string,query:URLSearchParams) {
  const draft=query.get("next")===propertyPresetPath ? "property" : query.get("draft")==="1" ? takeAgentDraft(email) :
    parseDraft({brief:query.get("brief"),language:query.get("language"),voice:query.get("voice")});
  if (!draft) return null;
  const key=confirmationKey(email);
  const now=Date.now();
  const saved=JSON.stringify({draft,expiresAt:now+86_400_000});
  try {
    for (let index=localStorage.length-1; index>=0; index--) {
      const candidate=localStorage.key(index);
      if (candidate?.startsWith(confirmationPrefix) && !pendingDraft(localStorage,candidate,now)) localStorage.removeItem(candidate);
    }
    localStorage.setItem(key,saved);
    return "browser";
  } catch {
    try {sessionStorage.setItem(key,saved);return "tab";}
    catch {return null;}
  }
}

function pendingDraft(storage:Storage,key:string,now:number) {
  try {
    const saved=JSON.parse(storage.getItem(key) || "null") as {draft?:unknown;expiresAt?:number} | null;
    if (!saved || typeof saved.expiresAt!=="number" || saved.expiresAt<=now) return null;
    return saved.draft==="property" ? "property" : parseDraft(saved.draft);
  } catch {return null;}
}

function recoverDraft(location:"sessionStorage"|"localStorage",key:string,email:string,propertyOnly:boolean) {
  try {
    const storage=window[location];
    const draft=pendingDraft(storage,key,Date.now());
    if (draft==="property") {
      storage.removeItem(key);
      return propertyPresetPath;
    }
    if (propertyOnly && draft) return null;
    if (draft && !saveAgentDraft(draft,email)) return null;
    storage.removeItem(key);
    return draft ? draftPath : null;
  } catch {return null;}
}

export function restoreConfirmedDraft(email:string | undefined,propertyOnly=false) {
  if (!email) return null;
  const key=confirmationKey(email);
  return recoverDraft("sessionStorage",key,email,propertyOnly) || recoverDraft("localStorage",key,email,propertyOnly);
}
