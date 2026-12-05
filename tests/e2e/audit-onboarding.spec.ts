import { expect, test } from "@playwright/test";

test("a private brief survives email confirmation in another tab for the matching account", async ({page,context}) => {
  const email=`confirmed-draft-${crypto.randomUUID()}@example.test`;
  const otherEmail=`other-draft-${crypto.randomUUID()}@example.test`;
  const password="test-passphrase-532";
  const registration=await page.request.post("/api/auth/signup",{data:{name:"Asha",email,password}});
  expect(registration.ok()).toBe(true);
  const otherRegistration=await page.request.post("/api/auth/signup",{data:{name:"Ravi",email:otherEmail,password}});
  expect(otherRegistration.ok()).toBe(true);
  await context.clearCookies();

  await page.goto("/");
  const draft="Ask about the buyer’s preferred time and tell our team to follow up.";
  await page.getByLabel("What should your voice agent do?").fill(draft);
  await page.getByLabel("Agent language").selectOption("Telugu");
  await page.getByRole("button",{name:"Build my agent"}).click();
  await expect(page).toHaveURL(/\/signup\?draft=1$/);
  await page.route("**/api/auth/signup",route=>route.fulfill({json:{user:null,message:"Check your email to confirm your account, then sign in."}}));
  await page.getByLabel("Your name").fill("Asha");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button",{name:"Create account"}).click();
  await expect(page.getByRole("status")).toContainText("Your agent draft will be here");

  await page.getByRole("link",{name:"Sign in",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Welcome back"})).toBeVisible();
  await page.getByLabel("Email address").fill(otherEmail);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button",{name:"Sign in",exact:true}).click();
  await expect(page).toHaveURL(/\/workspace$/);
  await expect(page.getByRole("heading",{name:"Workspace overview"})).toBeVisible();
  await expect(page.getByRole("dialog",{name:"New voice agent"})).toHaveCount(0);
  const otherWorkspace=await (await page.request.get("/api/workspace")).json();
  await context.clearCookies();

  const signIn=await context.newPage();
  await signIn.goto(new URL("/login",page.url()).href);
  // Simulate a different account taking over the shared session during the redirect.
  await signIn.route("**/api/workspace",route=>route.fulfill({json:otherWorkspace}));
  await signIn.getByLabel("Email address").fill(email);
  await signIn.getByLabel("Password").fill(password);
  await signIn.getByRole("button",{name:"Sign in",exact:true}).click();
  const dialog=signIn.getByRole("dialog",{name:"New voice agent"});
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Call brief")).toHaveValue("");
  await signIn.unroute("**/api/workspace");
  await signIn.goto("/workspace/agents?draft=1");
  await expect(dialog.getByLabel("Call brief")).toHaveValue(draft);
  await expect(dialog.getByRole("combobox",{name:"Language",exact:true})).toHaveValue("Telugu");
  expect(signIn.url()).not.toContain(encodeURIComponent(draft));
});

test("first-time visitors can reach content and navigate the public menu by keyboard",async ({page})=>{
  await page.setViewportSize({width:360,height:800});
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link",{name:"Skip to content"})).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();

  const toggle=page.getByRole("button",{name:"Open navigation"});
  await toggle.focus();
  await page.keyboard.press("Enter");
  const product=page.getByRole("button",{name:"Product"});
  await expect(product).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("navigation").getByRole("link",{name:/Instant leads/})).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(product).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(toggle).toBeFocused();
  await page.keyboard.press("Enter");
  await page.getByRole("button",{name:"Close navigation"}).focus();
  await page.keyboard.press("Tab");
  await expect(toggle).toHaveAttribute("aria-expanded","false");
  await expect(page.getByRole("link",{name:"Try a free practice call"})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(360);
});
