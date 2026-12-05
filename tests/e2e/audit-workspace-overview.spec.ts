import { expect, test } from "@playwright/test";

test("a new workspace guides a mobile user from agent creation to a practice result",async ({page})=>{
  await page.setViewportSize({width:320,height:720});
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Asha");
  await page.getByLabel("Email address").fill(`guided-${crypto.randomUUID()}@example.test`);
  await page.getByLabel("Password").fill("guided-onboarding-123");
  await page.getByRole("button",{name:"Create account"}).click();
  await expect(page).toHaveURL(/\/workspace$/);

  const next=page.getByRole("region",{name:"Create your first voice agent"});
  await expect(next.getByRole("list",{name:"First call progress"}).locator('[aria-current="step"]')).toContainText("Create an agent");
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(320);
  await next.getByRole("link",{name:"Create a voice agent"}).click();

  const editor=page.getByRole("dialog",{name:"New voice agent"});
  await editor.getByLabel("Agent name").fill("First call agent");
  await editor.getByLabel("Call brief").fill("Ask the customer which day works for a site visit.");
  await editor.getByRole("button",{name:"Create agent"}).click();
  await expect(editor).toBeHidden();

  await page.goto("/workspace");
  await page.getByRole("link",{name:"Try a practice call"}).click();
  const practice=page.getByRole("dialog",{name:"Practice call"});
  await expect(practice).toBeVisible();
  await practice.getByRole("button",{name:"Run simulation"}).click();
  await expect(page).toHaveURL(/\/workspace\/calls/);

  await page.goto("/workspace");
  await expect(page.getByRole("link",{name:"Review conversations"})).toBeVisible();
  await expect(page.getByRole("region",{name:"Recent practice calls"}).getByText("Sample customer")).toBeVisible();
});

test("overview distinguishes failed setup checks, real activity and practice history",async ({page})=>{
  await page.goto("/signup");
  await page.getByRole("button",{name:"Try a demo workspace"}).click();
  await expect(page).toHaveURL(/\/workspace$/);
  let recovered=false;
  await page.route("**/api/live?capabilities=1",route=>{
    if (!recovered) return route.fulfill({status:503,json:{error:"Call access failed."}});
    return route.fulfill({json:{enabled:false,canManageRecipients:true,numbers:[]}});
  });
  await page.route("**/api/live/usage?days=30",route=>route.fulfill({json:{totals:{calls:1}}}));

  await page.reload();
  const retry=page.getByRole("button",{name:"Retry call setup"});
  await expect(retry).toBeVisible();
  recovered=true;
  await retry.click();
  await expect(page.getByRole("link",{name:"Add a test number"})).toHaveAttribute("href","/workspace/connections#phone-numbers");
  await expect(page.getByText("1 live call request in the last 30 days.")).toBeVisible();
  await expect(page.getByRole("link",{name:"Review conversations"})).toBeVisible();
  await expect(page.getByRole("region",{name:"Recent practice calls"}).getByText(/Practice results will appear/)).toBeVisible();
});
