import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import type { LiveCampaign } from "../../lib/live-campaign";

test("operator reviews an imported live list, confirms the cap, pauses, resumes and exports the results",async ({page},info)=>{
  const phone="+919999999999",second="+918888888888",callerId="+917777777777";
  const id="a9df8fb4-7c89-4bf6-ad8a-338720f3ba87";
  const names=["Ananya","Ravi"];
  let row:LiveCampaign|undefined;
  const commands:string[]=[];
  await page.route("**/api/live?capabilities=1",route=>route.fulfill({json:{enabled:true,canManageRecipients:true,numbers:[phone,second]}}));
  await page.route("**/api/live/caller-ids",route=>route.fulfill({json:{callerIds:[callerId],defaultCallerId:callerId}}));
  await page.route("**/api/live/campaigns",async route=>{
    const req=route.request();
    if (req.method()==="GET") return route.fulfill({json:{campaigns:row ? [row] : []}});
    const input=req.postDataJSON();
    commands.push(input.action);
    if (input.action==="create") {
      expect(input.contacts[0]).toEqual({name:names[0],phone,variables:{city:"Pune"}});
      expect(input).toMatchObject({channels:1,callerId,retryDelays:[],startHour:9,endHour:18});
      row={id,status:"draft",next_run:null,revision:0,created:new Date().toISOString(),
        data:{...input,agentName:"Meera",startAt:Date.now(),maxAttempts:2,duplicates:1,
          recipients:[{name:names[0],phone,attempts:[]},{name:names[1],phone:second,attempts:[]},
            {name:"Excluded",phone:"+916666666666",attempts:[],excluded:"Number not approved"}]}};
    } else {
      expect(input.revision).toBe(row!.revision);
      if (input.action==="start") expect(input).toMatchObject({confirmed:true,maxAttempts:2});
      row!.status=input.action==="pause" ? "paused" : "running";
      row!.revision++;
    }
    return route.fulfill({json:{campaign:row}});
  });
  await page.clock.install();
  await page.goto("/signup");
  await page.getByRole("button",{name:"Try a demo workspace"}).click();
  await expect(page).toHaveURL(/\/workspace/);
  await page.goto("/workspace/campaigns");
  await page.getByRole("button",{name:"New live campaign"}).click();
  const editor=page.getByRole("dialog",{name:"New live campaign"});
  await editor.getByLabel("Campaign name").fill("December callbacks");
  await editor.getByLabel("Or paste contacts").fill("mobile,contact,city\n"+phone+",Ananya,Pune\n"+second+",Ravi,Kochi\n"+phone+",Duplicate,Pune\n+916666666666,Excluded,Delhi");
  await expect(editor.getByLabel("Caller ID")).toHaveValue(callerId);
  await editor.getByRole("button",{name:"Save live draft"}).click();
  const card=page.getByRole("article").filter({hasText:"December callbacks"});
  await expect(card.getByRole("cell",{name:"Number not approved"})).toBeVisible();
  await expect(card.getByText("1 duplicate row removed.")).toBeVisible();
  await card.getByRole("button",{name:"Review & start"}).click();
  const confirm=page.getByRole("dialog");
  await expect(confirm.getByText(/Up to 2 further attempts/)).toBeVisible();
  const start=confirm.getByRole("button",{name:"Start live campaign"});
  await expect(start).toBeDisabled();
  await expect(confirm.getByText(/Excluded/)).toHaveCount(0);
  expect(commands).toEqual(["create"]);
  await confirm.getByRole("checkbox").check();
  await start.click();
  await card.getByRole("button",{name:"Pause"}).click();
  await card.getByRole("button",{name:"Review & resume"}).click();
  await confirm.getByRole("checkbox").check();
  await confirm.getByRole("button",{name:"Resume live campaign"}).click();
  await expect(card.getByText("running",{exact:true})).toBeVisible();
  expect(commands).toEqual(["create","start","pause","start"]);
  row!.status="completed";
  row!.data.recipients[0].attempts.push({id:crypto.randomUUID(),status:"completed",started:Date.now(),duration:37});
  row!.data.recipients[1].attempts.push({id:crypto.randomUUID(),status:"no-answer",started:Date.now(),duration:0});
  await page.getByRole("button",{name:"Refresh campaigns"}).click();
  await expect(card.getByText("completed",{exact:true})).toBeVisible();
  row!.data.recipients[0].attempts[0].charge={amountMinor:44,currency:"INR",billableSeconds:37};
  await page.clock.fastForward(16_000);
  await expect(card.getByText("₹0.44")).toBeVisible();
  await expect(card.getByRole("link",{name:"Conversations"})).toHaveAttribute("href","/workspace/calls?liveCampaign="+id);
  const file=page.waitForEvent("download");
  await card.getByRole("button",{name:"Export list"}).click();
  const download=await file;
  expect(download.suggestedFilename()).toBe("campaign-"+id+".csv");
  const csv=await readFile(await download.path(),"utf8");
  expect(csv).toContain('"37","INR","0.44"');
  expect(csv).toContain('"no-answer"');
  expect(csv).toContain('"Number not approved"');
  await page.screenshot({path:info.outputPath("campaign.png"),fullPage:true});
  await page.setViewportSize({width:360,height:830});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(360);
  await page.screenshot({path:info.outputPath("mobile.png"),fullPage:true});
});
