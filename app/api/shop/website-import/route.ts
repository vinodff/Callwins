import type { NextRequest } from "next/server";
import { ApiError } from "../../../../lib/domain";
import { body, json } from "../../../../lib/http";
import { extractWebsiteFacts, websiteRelevantLinks } from "../../../../lib/website-facts";
import { readPublicWebsite } from "../../../../lib/website-pages";
import { withLiveWorkspace } from "../../../../lib-live/request";

export const runtime = "nodejs";

const nextImport = new Map<string, number>();
const importInterval = 8_000;

function reserveImport(owner: string) {
  const now = Date.now();
  for (const [id, expires] of nextImport) if (expires <= now) nextImport.delete(id);
  if (nextImport.has(owner) || nextImport.size >= 100) {
    throw new ApiError("Wait a few seconds before importing another website.", 429);
  }
  nextImport.set(owner, now + importInterval);
}

export function POST(req: NextRequest) {
  return withLiveWorkspace(req, async ({actor}) => {
    const {url} = await body(req);
    if (typeof url !== "string" || !url.trim() || url.length > 2048) throw new ApiError("Enter your public business website address.");
    reserveImport(actor.id);
    const signal = AbortSignal.any([req.signal, AbortSignal.timeout(12_000)]);
    const first = await readPublicWebsite(url, {signal});
    const origin = new URL(first.url).origin;
    const related = await Promise.allSettled(websiteRelevantLinks(first).map(link => readPublicWebsite(link, {sameOrigin:origin, signal})));
    const pages = [first, ...related.flatMap(result => result.status === "fulfilled" ? [result.value] : [])];
    const facts = extractWebsiteFacts(pages);
    return json({pages:pages.map(page=>page.url),facts});
  });
}
