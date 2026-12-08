import { expect, test, type Page } from "@playwright/test";
import type { Workspace } from "../../lib/types";

async function openDemo(page:Page):Promise<Workspace> {
  await page.goto("/signup");
  await page.getByRole("button", {name:"Try a demo workspace"}).click();
  await expect(page).toHaveURL(/\/workspace/);
  const response=await page.request.get("/api/workspace");
  expect(response.ok()).toBe(true);
  return response.json();
}

test("conversation links work on the current page and stay closed after dismissal",async ({page})=>{
  const demo=await openDemo(page);
  for (const [name,phone] of [["First caller","+12025550151"],["Second caller","+12025550152"]]) {
    const response=await page.request.post("/api/workspace",{data:{type:"call.test",agentId:demo.agents[0].id,name,phone,direction:"outbound",scenario:"interested"}});
    expect(response.ok()).toBe(true);
  }
  const state:Workspace=await (await page.request.get("/api/workspace")).json();
  const first=state.calls.find(call=>call.name==="First caller")!;
  const second=state.calls.find(call=>call.name==="Second caller")!;
  await page.goto(`/workspace/calls?call=${first.id}`);
  const details=page.getByRole("dialog", {name:"Conversation details"});
  await expect(details.getByRole("heading",{name:"First caller"})).toBeVisible();
  await page.evaluate(id=>window.history.pushState(null,"",`?call=${id}`),second.id);
  await expect(details.getByRole("heading",{name:"Second caller"})).toBeVisible();
  await page.goBack();
  await expect(details.getByRole("heading",{name:"First caller"})).toBeVisible();
  await details.getByRole("button",{name:"Close dialog"}).click();
  await expect(page).toHaveURL(/\/workspace\/calls\?mode=practice$/);
  await page.reload();
  await expect(page.getByRole("button",{name:"View conversation with First caller"})).toBeVisible();
  await expect(details).toHaveCount(0);
});

test("can retry a history load and never reports no calls while the request is pending",async ({page})=>{
  await openDemo(page);
  let recovered=false;
  const failRequests=Promise.withResolvers<void>();
  await page.route("**/api/live",async route=>{
    if (recovered) return route.fulfill({json:{calls:[]}});
    await failRequests.promise;
    return route.fulfill({status:503,json:{error:"The gateway is unavailable."}});
  });
  try {
    await page.goto("/workspace/calls");
    await expect(page.getByText("Loading live calls…")).toBeVisible();
    await expect(page.getByText("No live calls yet")).toHaveCount(0);
    failRequests.resolve();
    const error=page.getByRole("alert").filter({hasText:"The gateway is unavailable."});
    await expect(error).toBeVisible();
    recovered=true;
    await error.getByRole("button",{name:"Retry loading live calls"}).click();
    await expect(page.getByRole("heading",{name:"No live calls yet"})).toBeVisible();
  } finally { failRequests.resolve(); }
});

test("opens the first practice call directly with fictional details ready",async ({page})=>{
  const demo=await openDemo(page);
  await page.goto(`/workspace/agents?test=${demo.agents[0].id}`);
  const practice=page.getByRole("dialog",{name:"Practice call"});
  await expect(practice.getByText(/without dialing a phone/i)).toBeVisible();
  await expect(practice.getByLabel("Contact name")).toHaveValue("Sample customer");
  await practice.getByRole("button",{name:"Run simulation"}).click();
  await expect(page.getByRole("button",{name:"View conversation with Sample customer"})).toBeVisible();
});
