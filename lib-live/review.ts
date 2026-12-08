import type { LiveCallReview, PropertyLeadDetails } from "../lib/types";

const propertyTextFields = ["budget","preferredArea","timeline","preferredVisit","callbackTime"] as const;
const propertyFlags = ["optOut","needsHuman"] as const;

function readPropertyDetails(value:unknown):PropertyLeadDetails | null {
  if (!value || typeof value!=="object" || Array.isArray(value)) return null;
  const raw=value as Record<string,unknown>;
  const details:PropertyLeadDetails={};
  for (const key of propertyTextFields) {
    const item=raw[key];
    if (item==null) continue;
    if (typeof item!=="string" || item.length>180) return null;
    if (item.trim()) details[key]=item.trim();
  }
  for (const key of propertyFlags) {
    const item=raw[key];
    if (item==null) continue;
    if (typeof item!=="boolean") return null;
    details[key]=item;
  }
  return details;
}

export function readCallReview(value:unknown):LiveCallReview | null {
  if (!value || typeof value!=="object" || Array.isArray(value)) return null;
  const {summary,nextStep,outcome,property}=value as Record<string,unknown>;
  if (typeof summary!=="string" || !summary.trim() || summary.length>1200 || typeof nextStep!=="string" || nextStep.length>600) return null;
  if (outcome!=="interested" && outcome!=="callback" && outcome!=="declined" && outcome!=="unclear") return null;
  if (property!==undefined) {
    const details=readPropertyDetails(property);
    if (!details) return null;
    return {summary:summary.trim(),nextStep:nextStep.trim(),outcome,property:details};
  }
  return {summary:summary.trim(),nextStep:nextStep.trim(),outcome};
}
