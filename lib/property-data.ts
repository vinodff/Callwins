import type { PropertyProject } from "./types";

export const propertyProjectLimits={name:100,location:160,priceGuide:240,details:1500,visitNotes:350};

export function readPropertyProject(value:unknown):PropertyProject | null {
  if (!value || typeof value!=="object" || Array.isArray(value)) return null;
  const fields=value as Record<keyof PropertyProject,unknown>;
  const clean={name:"",location:"",priceGuide:"",details:"",visitNotes:""};
  for (const key of Object.keys(clean) as (keyof PropertyProject)[]) {
    const item=fields[key] ?? "";
    if (typeof item!=="string" || item.length>propertyProjectLimits[key]) return null;
    clean[key]=item.trim();
  }
  return clean.name && clean.location ? clean : null;
}
