import type { LiveCallReview } from "../lib/types";

export function readCallReview(value:unknown):LiveCallReview | null {
  if (!value || typeof value!=="object" || Array.isArray(value)) return null;
  const {summary,nextStep,outcome}=value as Record<string,unknown>;
  if (typeof summary!=="string" || !summary.trim() || summary.length>1200 || typeof nextStep!=="string" || nextStep.length>600) return null;
  if (outcome!=="interested" && outcome!=="callback" && outcome!=="declined" && outcome!=="unclear") return null;
  return {summary:summary.trim(),nextStep:nextStep.trim(),outcome};
}
