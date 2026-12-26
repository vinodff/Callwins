import type { Campaign, LiveCall, LiveCarrierCharge } from "./types";

export interface CampaignAttempt {
  id:string;
  started:number;
  status:LiveCall["status"];
  duration:number;
  charge?:LiveCarrierCharge;
}
export interface CampaignRecipient {
  name:string;
  phone:string;
  variables?:Record<string,string>;
  attempts:CampaignAttempt[];
  due?:number;
  excluded?:string;
}
export interface LiveCampaign {
  id:string;
  revision:number;
  created:string;
  next_run:string|null;
  status:Campaign["status"]|"cancelled";
  data:Pick<Campaign,"name"|"agentId"|"agentName"|"startHour"|"endHour"|"days"|"holidays"|"skipRecentDays"|"retryDelays"> & {
    callerId:string;
    followupWebsite?:string;
    recipients:CampaignRecipient[];
    duplicates:number;
    maxAttempts:number;
    startAt:number;
    stopAt?:number;
    confirmedAt?:number;
    active?:number;
    notice?:string;
  };
}
export function campaignStats({data}:LiveCampaign) {
  const attempts=data.recipients.flatMap(row=>row.attempts);
  const skipped=data.recipients.filter(row=>row.excluded).length;
  const waiting=data.recipients.filter(row=>!row.excluded && (!row.attempts.length || row.due!==undefined)).length;
  return {
    attempts:attempts.length,skipped,waiting,
    eligible:data.recipients.length-skipped,
    processed:data.recipients.length-waiting-Number(data.active!==undefined),
    connected:attempts.filter(row=>row.status==="completed" || row.status==="connected").length,
    retrying:data.recipients.filter(row=>row.due!==undefined).length,
    seconds:attempts.reduce((sum,a)=>sum+a.duration,0),
  };
}

// India uses a constant UTC+05:30 offset. End hours are exclusive.
export function nextCallingTime(data:LiveCampaign["data"],after:number) {
  const offset=19_800_000;
  const earliest=Math.max(after,data.startAt);
  const local=new Date(earliest+offset);
  for (let n=0;n<3700;n++) {
    if ((!data.days || data.days.includes(local.getUTCDay())) && !data.holidays?.includes(local.toISOString().slice(0,10)) &&
        local.getUTCHours()<data.endHour) {
      if (local.getUTCHours()<data.startHour) local.setUTCHours(data.startHour,0,0,0);
      return local.getTime()-offset;
    }
    local.setUTCHours(24,0,0,0);
  }
  throw new Error("No available calling day.");
}
