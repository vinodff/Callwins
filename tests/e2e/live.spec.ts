import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import type { Workspace } from "../../lib/types";

test("an opted-in lead stays pending until the operator confirms the same callback ID",async ({page})=>{
  const phone="+919999999999",callerId="+918888888888";
  let queued=false;
  let callbackId="";
  const access={enabled:true,canManageRecipients:true,fixedRecipient:true,numbers:[phone]};
  await page.route("**/api/live/caller-ids",route=>route.fulfill({json:{callerIds:[callerId],defaultCallerId:callerId}}));
  await page.route(/\/api\/live(?:\?|$)/,route=>{
    const req=route.request();
    const call={id:callbackId,phone,callerId,agentName:"Sample",agentId:"test",language:"Hindi",name:"CRM lead",transcript:[],
      status:"queued",duration:0,hasReceipt:true,retryAt:0,createdAt:new Date().toISOString()};
    if (req.method()==="GET") return route.fulfill({json:{...access,calls:queued ? [call] : []}});
    expect(queued).toBe(false);
    expect(req.postDataJSON()).toMatchObject({id:callbackId,phone,name:"CRM lead",confirmed:true,action:"queue"});
    queued=true;
    return route.fulfill({status:202,json:{call}});
  });
  await page.goto("/signup");
  await page.getByRole("button",{name:"Try a demo workspace"}).click();
  await expect(page).toHaveURL(/\/workspace/);
  await page.goto("/workspace/leads");
  await page.getByRole("button",{name:"Callbacks",exact:true}).click();
  await page.getByLabel("Contact name").fill("CRM lead");
  await page.getByLabel("Phone number").fill(phone);
  await page.getByLabel("Lead source").selectOption("CRM");
  await page.getByRole("checkbox",{name:/agreed to receive a callback/}).check();
  await page.getByRole("button",{name:"Save callback request"}).click();
  await expect(page.getByRole("article").filter({hasText:"CRM lead"})).toBeVisible();
  const workspace=await (await page.request.get("/api/workspace")).json();
  expect(workspace.callbackLeads).toHaveLength(1);
  expect(workspace.callbackLeads[0].keyHash).toBeUndefined();
  callbackId=workspace.callbackLeads[0].id;
  await page.getByRole("button",{name:"Review live call"}).click();
  const dial=page.getByRole("dialog");
  await expect(dial.getByLabel("Approved test number")).toBeDisabled();
  await expect(dial.getByLabel("Contact name")).not.toBeEditable();
  expect(queued).toBe(false);
  await dial.getByRole("checkbox").check();
  await dial.getByRole("button",{name:"Place real call"}).click();
  await expect(page).toHaveURL("/workspace/calls?live="+callbackId);
  await expect(page.getByRole("dialog").getByRole("status")).toHaveText("Queued");
  expect(queued).toBe(true);
});

test("a fixed pilot can only confirm the approved number and reopen a settled call",async ({page})=>{
  const phone="+919999999999",callerId="+918888888888",id="49fa1f29-a961-45cb-81f9-2bf9b24ac846";
  const access={enabled:true,canManageRecipients:true,fixedRecipient:true,numbers:[phone]};
  const call={id,phone,callerId,agentName:"Sample agent",agentId:"test",language:"Hindi",name:"Pilot test",
    transcript:[{speaker:"Agent",text:"Is the audio clear?"},{speaker:"Contact",text:"Yes, it is clear."}],
    status:"completed",duration:124,hasReceipt:true,retryAt:0,createdAt:new Date().toISOString(),
    review:{summary:"The audio check passed.",nextStep:"No follow-up needed.",outcome:"unclear"},
    carrierCharge:{amountMinor:132,currency:"INR",billableSeconds:123}};
  await page.route("**/api/live/caller-ids",route=>route.fulfill({json:{callerIds:[callerId],defaultCallerId:callerId}}));
  await page.route(/\/api\/live(?:\?|$)/,route=>{
    expect(route.request().method()).toBe("GET");
    return route.fulfill({json:{...access,calls:[call]}});
  });
  await page.goto("/signup");
  await page.getByRole("button",{name:"Try a demo workspace"}).click();
  await expect(page).toHaveURL(/\/workspace/);
  await page.goto("/workspace/connections");
  const recipients=page.getByRole("region",{name:"Live test recipients"});
  await expect(recipients.getByText(phone)).toBeVisible();
  await expect(recipients.getByRole("button",{name:/Add|Remove/})).toHaveCount(0);
  await page.goto("/workspace/agents");
  await page.getByRole("button",{name:"Place live test call"}).click();
  const dial=page.getByRole("dialog");
  await expect(dial.getByLabel("Approved test number")).toHaveValue(phone);
  await expect(dial.getByRole("button",{name:"Add another test number"})).toHaveCount(0);
  await dial.getByLabel("Contact name").fill("Pilot test");
  const place=dial.getByRole("button",{name:"Place real call"});
  await expect(place).toBeDisabled();
  await dial.getByRole("checkbox").check();
  await expect(place).toBeEnabled();
  await dial.getByRole("button",{name:"Cancel"}).click();
  await page.goto("/workspace/calls?live="+id);
  const details=page.getByRole("dialog",{name:"Live call details"});
  await expect(details.getByRole("status")).toHaveText("Completed");
  await expect(details.getByText("Yes, it is clear.")).toBeVisible();
  await expect(details.getByText(call.review.summary)).toBeVisible();
  await expect(details.getByText(/₹1\.32 for 123 billed seconds/)).toBeVisible();
});

test("adds another approved recipient, selects a caller ID and syncs the live transcript", async ({page}) => {
  await page.goto("/signup");
  await page.getByRole("button", {name:"Try a demo workspace"}).click();
  await expect(page).toHaveURL(/\/workspace/);
  const state:Workspace = await (await page.request.get("/api/workspace")).json();
  const agent = state.agents[0];
  const phone = "+919999999999";
  const numbers = ["+919999999998"];
  const callerId = "+918888888888";
  const defaultCallerId = "+918888888887";
  const access = {enabled:true, canManageRecipients:true, numbers};
  const transcript = [{speaker:"Contact", text:"I received the test call."}];
  const review = {summary:"The contact confirmed that the call reached them.",nextStep:"Schedule a follow-up demo.",outcome:"interested"};
  let id:string | undefined;
  let synced = false;
  let reviewed = false;
  const call = () => ({
    id, agentId:agent.id, agentName:agent.name, language:agent.language,
    name:"Pilot contact", phone, callerId, createdAt:new Date().toISOString(),
    status:synced ? "completed" : "queued", duration:synced ? 14 : 0,
    transcript:synced ? transcript : [], hasReceipt:true, retryAt:0, review:reviewed ? review : undefined,
  });

  // Replace the live API at the browser boundary. No telephone number is dialed.
  await page.route("**/api/live/caller-ids",route=>route.fulfill({json:{callerIds:[defaultCallerId,callerId], defaultCallerId}}));
  await page.route("**/api/live/recipients",async route=>{
    expect(route.request().postDataJSON()).toEqual({action:"add",phone:"9999999999",confirmed:true});
    numbers.push(phone);
    await route.fulfill({json:{numbers,phone,canManage:true}});
  });
  await page.route(/\/api\/live(?:\?|$)/, async route => {
    const request = route.request();
    if (request.method() === "GET") {
      return route.fulfill({json:{...access, calls:id ? [call()] : []}});
    }
    const input = request.postDataJSON();
    if (input.action === "queue") {
      expect(id).toBeUndefined();
      expect(input).toMatchObject({agentId:agent.id, confirmed:true, name:"Pilot contact", phone, callerId});
      expect(input.id).toMatch(/^[\da-f-]{36}$/);
      id = input.id;
      return route.fulfill({status:202, json:{call:call()}});
    }
    if (input.action==="review") {
      expect(input.id).toBe(id);
      expect(synced).toBe(true);
      reviewed=true;
    } else {
      expect(input).toMatchObject({action:"refresh", id});
      synced=true;
    }
    return route.fulfill({json:{call:call()}});
  });

  await page.goto("/workspace/agents");
  await page.getByRole("button", {name:"Place live test call"}).click();
  const dial = page.getByRole("dialog", {name:"Place a live test call"});
  await dial.getByLabel("Contact name").fill("Pilot contact");
  await dial.getByRole("button", {name:"Add another test number"}).click();
  await dial.getByLabel("Indian phone number").fill("9999999999");
  const add = dial.getByRole("button", {name:"Add test recipient"});
  await expect(add).toBeDisabled();
  await dial.getByRole("checkbox").check();
  await add.click();
  await expect(dial.getByLabel("Approved test number")).toHaveValue(phone);
  await expect(dial.getByLabel("Contact name")).toHaveValue("Pilot contact");
  await dial.getByLabel("Caller ID").selectOption(callerId);
  const placeCall = dial.getByRole("button", {name:"Place real call"});
  await expect(placeCall).toBeDisabled();
  await dial.getByRole("checkbox").check();
  await placeCall.click();
  await expect(page).toHaveURL(/\/workspace\/calls\?live=/);
  const details = page.getByRole("dialog", {name:"Live call details"});
  await expect(details.getByRole("status")).toHaveText("Queued");
  await details.getByRole("button", {name:"Refresh carrier status"}).click();
  await expect(details.getByRole("status")).toHaveText("Completed");
  await expect(details.getByText(transcript[0].text)).toBeVisible();
  await details.getByRole("button", {name:"Generate AI call notes"}).click();
  await expect(details.getByText(review.summary)).toBeVisible();
  await details.getByRole("button", {name:"Close dialog"}).click();
  await expect(details).toBeHidden();
  const search=page.getByPlaceholder("Search conversations");
  await search.fill("unrelated query");
  await expect(page.getByRole("button",{name:/Pilot contact/})).toHaveCount(0);
  await search.fill("follow-up demo");
  await expect(page.getByRole("button",{name:/Pilot contact/})).toBeVisible();
  const file=page.waitForEvent("download");
  await page.getByRole("button",{name:"Export CSV"}).click();
  const csv=await readFile(await (await file).path(),"utf8");
  expect(csv).toContain(review.summary);
  expect(csv).toContain(transcript[0].text);
  expect(csv).toContain('"Live"');
});

test("manages recipients when the test list is empty and after its last number is removed", async ({page}) => {
  await page.goto("/signup");
  await page.getByRole("button", {name:"Try a demo workspace"}).click();
  await expect(page).toHaveURL(/\/workspace/);

  const phone = "+919999999996";
  const callerId = "+918888888885";
  let numbers:string[] = [];
  await page.route(/\/api\/live\?capabilities=1$/,route=>route.fulfill({json:{enabled:numbers.length>0, canManageRecipients:true, numbers}}));
  await page.route("**/api/live/caller-ids",route=>route.fulfill({json:{callerIds:[callerId],defaultCallerId:callerId}}));
  await page.route("**/api/live/recipients",async route=>{
    const input = route.request().postDataJSON();
    if (input.action === "add") {
      expect(input).toMatchObject({phone:"9999999996",confirmed:true});
      numbers = [phone];
    } else {
      expect(input).toEqual({action:"remove",phone});
      numbers = [];
    }
    await route.fulfill({json:{numbers,phone,canManage:true}});
  });

  await page.goto("/workspace/connections");
  const recipients = page.getByRole("region", {name:"Live test recipients"});
  const business = page.getByRole("region", {name:"Business caller IDs"});
  await expect(recipients.getByText("No live test recipients yet.")).toBeVisible();
  await expect(business.getByText(callerId)).toBeVisible();
  await recipients.getByLabel("Indian phone number").fill("9999999996");
  await recipients.getByRole("checkbox").check();
  await recipients.getByRole("button", {name:"Add test recipient"}).click();
  await expect(recipients.getByRole("status")).toContainText("Approved " + phone);
  await recipients.getByRole("button", {name:"Remove " + phone}).click();
  await expect(recipients.getByRole("status")).toContainText("Removed " + phone);
  await expect(recipients.getByText("No live test recipients yet.")).toBeVisible();
  await page.getByRole("link", {name:"Voice agents"}).click();
  await page.getByRole("button", {name:"Place live test call"}).click();
  const dial = page.getByRole("dialog", {name:"Place a live test call"});
  await expect(dial.getByLabel("Indian phone number")).toBeVisible();
  await expect(dial.getByRole("button", {name:"Add test recipient"})).toBeDisabled();
});
