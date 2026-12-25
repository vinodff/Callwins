import type { NextRequest } from "next/server";
import { ApiError } from "../../../../lib/domain";
import { body, json } from "../../../../lib/http";
import { campaignsEnabled, campaignView, listCampaigns, manageCampaign } from "../../../../lib-live/campaigns";
import { withLiveWorkspace } from "../../../../lib-live/request";

export const runtime="nodejs";
export const dynamic="force-dynamic";

export function GET(req:NextRequest) {
  return withLiveWorkspace(req,async ({actor,read})=>{
    if (!campaignsEnabled(actor)) throw new ApiError("Live campaigns are unavailable for this account.",403);
    const [rows,state]=await Promise.all([listCampaigns(actor.id),read()]);
    const calls=new Map(state.liveCalls?.map(c=>[c.id,c]));
    const campaigns=rows.map(row=>campaignView(row,calls));
    return json({campaigns});
  });
}

export function POST(req:NextRequest) {
  return withLiveWorkspace(req,async ({actor,read})=>{
    const input=await body(req);
    return json({campaign:await manageCampaign(actor,await read(),input)},input.action==="create" ? 201 : 200);
  });
}
