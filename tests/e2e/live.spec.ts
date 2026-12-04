import { expect, test } from "@playwright/test";
import type { Workspace } from "../../lib/types";

test("confirms an approved live test call and displays its synced transcript", async ({page}) => {
  await page.goto("/signup");
  await page.getByRole("button", {name:"Try a demo workspace"}).click();
  await expect(page).toHaveURL(/\/workspace/);
  const state:Workspace = await (await page.request.get("/api/workspace")).json();
  const agent = state.agents[0];
  const phone = "+919999999999";
  const access = {enabled:true, numbers:[phone]};
  const transcript = [{speaker:"Contact", text:"I received the test call."}];
  let id:string | undefined;
  let synced = false;
  const call = () => ({
    id, agentId:agent.id, agentName:agent.name, language:agent.language,
    name:"Pilot contact", phone, createdAt:new Date().toISOString(),
    status:synced ? "completed" : "queued", duration:synced ? 14 : 0,
    transcript:synced ? transcript : [], hasReceipt:true, retryAt:0,
  });

  // Replace the live API at the browser boundary. No telephone number is dialed.
  await page.route(/\/api\/live(?:\?|$)/, async route => {
    const request = route.request();
    if (request.method() === "GET") {
      return route.fulfill({json:{...access, calls:id ? [call()] : []}});
    }
    const input = request.postDataJSON();
    if (input.action === "queue") {
      expect(id).toBeUndefined();
      expect(input).toMatchObject({agentId:agent.id, confirmed:true, name:"Pilot contact", phone});
      expect(input.id).toMatch(/^[\da-f-]{36}$/);
      id = input.id;
      return route.fulfill({status:202, json:{call:call()}});
    }
    expect(input).toMatchObject({action:"refresh", id});
    synced = true;
    return route.fulfill({json:{call:call()}});
  });

  await page.goto("/workspace/agents");
  await page.getByRole("button", {name:"Place live test call"}).click();
  const dial = page.getByRole("dialog", {name:"Place a live test call"});
  await dial.getByLabel("Contact name").fill("Pilot contact");
  await dial.getByLabel("Approved test number").selectOption(phone);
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
});
