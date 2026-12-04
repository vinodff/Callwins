import { expect, test } from "@playwright/test";

test("pricing recalculates, voice media is playable and a workflow can be previewed",async ({page})=>{
  await page.goto("/pricing");
  await expect(page.getByText("₹15,649",{exact:true})).toBeVisible();
  await page.getByLabel("Connected calls per month").fill("1000");
  await page.getByRole("button",{name:"Premium · ₹6.80/min"}).click();
  await page.getByRole("button",{name:"Add channel"}).click();
  await expect(page.getByText("₹11,498",{exact:true})).toBeVisible();
  await page.goto("/product/inbound");
  await page.getByRole("button",{name:"Next step"}).click();
  await expect(page.getByText("Mira answered",{exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Next step"}).click();
  await expect(page.getByText("Result saved",{exact:true})).toBeVisible();
  await page.goto("/voices");
  await page.getByLabel("Voice sample language").selectOption("Marathi");
  const media=page.waitForResponse(r=>new URL(r.url()).pathname.startsWith("/samples/") && r.ok());
  await page.getByRole("button",{name:/^Play .* in Marathi$/}).first().click();
  expect((await media).headers()["content-type"]).toContain("audio");
  await expect(page.getByRole("button",{name:/^Stop .* in Marathi$/}).first()).toHaveAttribute("aria-pressed","true");
});

test("saves a contact inquiry and a partner application through their public forms",async ({page})=>{
  const details=async (partner:boolean)=>{
    await page.getByLabel("Full name").fill("Asha Testing");
    await page.getByLabel(partner ? "Agency name" : "Business name").fill("Example QA");
    await page.getByLabel("Work email").fill("tester@example.test");
    await page.getByLabel("Phone number").fill("+12025550121");
  };
  await page.goto("/contact");
  await details(false);
  await page.getByLabel("Industry").selectOption("Education");
  await page.getByLabel("What should your voice agent do?").fill("We would like to rehearse appointment confirmation calls.");
  await page.getByRole("button",{name:"Submit enquiry"}).click();
  await expect(page.getByRole("heading",{name:"Enquiry saved"})).toBeVisible();
  await page.goto("/partners/apply");
  await details(true);
  await page.getByLabel("Website or social profile").fill("example.test");
  await page.getByLabel("Location").fill("Pune");
  await page.getByLabel("Services you offer").fill("Customer service workflows");
  await page.getByLabel("How would you introduce voice agents to your clients?").fill("We will run a simulated pilot with the reception team.");
  await page.getByRole("checkbox").check();
  await page.getByRole("button",{name:"Submit application"}).click();
  await expect(page.getByRole("heading",{name:"Application saved"})).toBeVisible();
  expect((await page.request.post("/api/requests",{data:{id:"missing"}})).status()).toBe(400);
});

test("keeps the public and workspace navigation usable on mobile",async ({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto("/");
  await page.getByRole("button",{name:"Open navigation"}).click();
  await page.getByRole("navigation",{name:"Main navigation"}).getByRole("link",{name:"Pricing"}).click();
  await expect(page).toHaveURL("/pricing");
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
  await page.goto("/signup");
  await page.getByRole("button",{name:"Try a demo workspace"}).click();
  await expect(page).toHaveURL("/workspace");
  await expect(page.getByRole("heading",{level:1})).toBeVisible();
  const menu=page.getByRole("button",{name:"Open navigation"});
  await menu.click();
  await expect(page.getByRole("button",{name:"Close menu"})).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
  await menu.click();
  await page.getByRole("link",{name:"Voice agents",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Voice agents",exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
});
