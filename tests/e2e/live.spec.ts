import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import type { Workspace } from "../../lib/types";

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
