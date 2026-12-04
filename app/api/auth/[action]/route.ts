import type { NextRequest } from "next/server";
import { callback, current, failed, json, sign } from "../../../../lib/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{action:string}> };
export async function GET(req:NextRequest,context:Context) {
  try {
    const {action}=await context.params;
    if (action==="me") return await current(req);
    if (action==="callback") return await callback(req);
    return json({error:"Unknown account endpoint."},404);
  }
  catch (error) {return failed(error);}
}
export async function POST(req:NextRequest,context:Context) {
  try {return await sign(req,(await context.params).action);}
  catch (error) {return failed(error);}
}
