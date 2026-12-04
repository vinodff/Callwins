import { expect, test } from "@playwright/test";
import type { LiveUsageReport } from "../../lib-live/usage";

test("billing shows live activity and reported carrier charges separately from test credits",async ({page})=>{
  const sample:LiveUsageReport={
    days:30,
    startDate:"2026-11-05",
    endDate:"2026-12-04",
    totals:{calls:4,completed:2,connectedSeconds:97,coverage:{reported:1,eligible:2}},
    daily:[{date:"2026-12-04",calls:4,completed:2,connectedSeconds:97}],
    statuses:[{status:"completed",count:2},{status:"no-answer",count:2}],
    outcomes:[{outcome:"interested",count:1}],
    agents:[{agentId:"test-agent",agentName:"Telugu test agent",calls:4,completed:2,connectedSeconds:97}],
    carrierCharges:[{currency:"INR",amountMinor:44}],
  };
  let failShortPeriod=true;
  await page.route(/\/api\/live\/usage\?days=/,async route=>{
    const period=new URL(route.request().url()).searchParams.get("days");
    if(period==="7"){
      if(failShortPeriod){
        failShortPeriod=false;
        await route.fulfill({status:503,json:{error:"Usage is temporarily unavailable."}});
        return;
      }
      await route.fulfill({json:{...sample,days:7,startDate:"2026-11-28",totals:{calls:0,completed:0,connectedSeconds:0,coverage:{reported:0,eligible:0}},
        daily:[],statuses:[],outcomes:[],agents:[],carrierCharges:[]}});
      return;
    }
    expect(period).toBe("30");
    await route.fulfill({json:sample});
  });
  await page.goto("/signup");
  await page.getByRole("button",{name:"Try a demo workspace"}).click();
  await expect(page).toHaveURL(/\/workspace/);
  await page.getByRole("link",{name:"Billing & usage"}).click();
  const live=page.getByRole("region",{name:"Live calling usage"});
  await expect(live.getByText("₹0.44",{exact:true})).toBeVisible();
  await expect(live.getByText(/charges for 1 of 2 eligible calls/)).toBeVisible();
  await expect(live.getByRole("link",{name:"Open Conversations"})).toHaveAttribute("href","/workspace/calls");
  await expect(live.getByText("Connected talk time",{exact:true})).toBeVisible();
  await expect(live.getByRole("strong").filter({hasText:"1 min 37 sec"})).toBeVisible();
  await expect(live.getByText("Interested",{exact:true})).toBeVisible();
  await live.getByText("Usage by agent",{exact:true}).click();
  await expect(live.getByRole("rowheader",{name:"Telugu test agent"})).toBeVisible();
  await live.getByText("Daily activity",{exact:true}).click();
  await expect(live.getByRole("rowheader",{name:"4 Dec 2026"})).toBeVisible();
  await expect(page.getByRole("heading",{name:"Billing preview"})).toBeVisible();
  await expect(page.getByRole("button",{name:"Add credits"})).toBeVisible();

  await live.getByLabel("Report period").selectOption("7");
  await expect(live.getByRole("alert")).toHaveText("Usage is temporarily unavailable.");
  await expect(live.getByText("₹0.44",{exact:true})).toHaveCount(0);
  await live.getByRole("button",{name:"Refresh usage"}).click();
  await expect(live.getByText("No live call activity in this period.")).toBeVisible();
});
