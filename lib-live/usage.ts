import { ApiError } from "../lib/domain";
import { carrierStatuses, type LiveCall, type LiveCallReview } from "../lib/types";

export type LiveUsageDays=7 | 30 | 90;

type Counts={calls:number;completed:number;connectedSeconds:number};
type LiveStatus=LiveCall["status"];
type LiveOutcome=LiveCallReview["outcome"];
type VerifiedCharge={currency:string;amountMinor:number};

export interface LiveUsageReport {
  days:LiveUsageDays;
  startDate:string;
  endDate:string;
  totals:Counts & {coverage:{reported:number;eligible:number}};
  daily:(Counts & {date:string})[];
  statuses:{status:LiveStatus;count:number}[];
  outcomes:{outcome:LiveOutcome;count:number}[];
  agents:(Counts & {agentId:string;agentName:string})[];
  carrierCharges:VerifiedCharge[];
}

const dateFormatter=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit",calendar:"gregory",numberingSystem:"latn"});
const statuses:readonly LiveStatus[]=["submitting","unconfirmed",...carrierStatuses];
const outcomes:readonly LiveOutcome[]=["interested","callback","declined","unclear"];
const terminal=new Set<LiveStatus>(["completed","failed","no-answer","busy"]);
const dayMs=86_400_000;
const blankCounts=():Counts=>({calls:0,completed:0,connectedSeconds:0});

export function parseLiveUsageDays(value:string | null):LiveUsageDays {
  if (value===null || value==="30") return 30;
  if (value==="7") return 7;
  if (value==="90") return 90;
  throw new ApiError("Choose a range of 7, 30, or 90 days.",400);
}

function indiaDate(timestamp:number) {
  const parts=dateFormatter.formatToParts(timestamp);
  const read=(type:Intl.DateTimeFormatPartTypes)=>parts.find(part=>part.type===type)?.value;
  return `${read("year")}-${read("month")}-${read("day")}`;
}

export function summarizeLiveUsage(
  calls:readonly LiveCall[], days:LiveUsageDays, verifyCharge:(call:LiveCall)=>VerifiedCharge | null | undefined, now=new Date(),
):LiveUsageReport {
  const endDate=indiaDate(now.getTime());
  const endDay=Date.parse(endDate);
  const daily=Array.from({length:days},(_,index)=>({
    date:new Date(endDay-(days-1-index)*dayMs).toISOString().slice(0,10),...blankCounts(),
  }));
  const startDate=daily[0].date;
  const rowsByDate=new Map(daily.map(row=>[row.date,row]));
  const statusCounts=new Map<LiveStatus,number>();
  const outcomeCounts=new Map<LiveOutcome,number>();
  const agentCounts=new Map<string,Counts & {agentId:string;agentName:string;latest:number}>();
  const chargeTotals=new Map<string,number>();
  const seen=new Set<string>();
  const totals={...blankCounts(),coverage:{reported:0,eligible:0}};
  for (const call of calls) {
    if (!call || typeof call.id!=="string" || !call.id || typeof call.agentId!=="string" ||
        typeof call.agentName!=="string" || typeof call.createdAt!=="string" || !statuses.includes(call.status)) continue;
    const created=Date.parse(call.createdAt);
    if (!Number.isFinite(created) || created>now.getTime()) continue;
    const row=rowsByDate.get(indiaDate(created));
    if (!row || seen.has(call.id)) continue;
    seen.add(call.id);
    let agent=agentCounts.get(call.agentId);
    if (!agent) {
      agent={agentId:call.agentId,agentName:call.agentName,latest:created,...blankCounts()};
      agentCounts.set(call.agentId,agent);
    } else if (created>agent.latest) {
      agent.agentName=call.agentName;
      agent.latest=created;
    }
    const completed=call.status==="completed";
    const connectedSeconds=(call.status==="connected" || completed || call.status==="failed") &&
      Number.isSafeInteger(call.duration) && call.duration>0 ? call.duration : 0;
    for (const counts of [totals,row,agent]) {
      counts.calls++;
      counts.completed+=Number(completed);
      counts.connectedSeconds+=connectedSeconds;
    }
    statusCounts.set(call.status,(statusCounts.get(call.status) ?? 0)+1);
    const outcome=call.review?.outcome;
    if (completed && outcome && outcomes.includes(outcome)) {
      outcomeCounts.set(outcome,(outcomeCounts.get(outcome) ?? 0)+1);
    }
    if (!terminal.has(call.status) || !call.gatewayId) continue;
    totals.coverage.eligible++;
    const charge=verifyCharge(call);
    if (charge) {
      totals.coverage.reported++;
      chargeTotals.set(charge.currency,(chargeTotals.get(charge.currency) ?? 0)+charge.amountMinor);
    }
  }

  return {
    days,startDate,endDate,totals,daily,
    statuses:statuses.flatMap(status=>{
      const count=statusCounts.get(status);
      return count ? [{status,count}] : [];
    }),
    outcomes:outcomes.flatMap(outcome=>{
      const count=outcomeCounts.get(outcome);
      return count ? [{outcome,count}] : [];
    }),
    agents:[...agentCounts.values()].sort((left,right)=>right.calls-left.calls || left.agentName.localeCompare(right.agentName) || left.agentId.localeCompare(right.agentId))
      .map(({agentId,agentName,calls,completed,connectedSeconds})=>({agentId,agentName,calls,completed,connectedSeconds})),
    carrierCharges:[...chargeTotals.entries()].sort(([left],[right])=>left.localeCompare(right)).map(([currency,amountMinor])=>({currency,amountMinor})),
  };
}
