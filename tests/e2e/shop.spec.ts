import { expect, test } from "@playwright/test";

test("a mobile shop owner sets up a practice call and follows up only on the permitted channel",async ({page})=>{
  await page.setViewportSize({width:360,height:780});
  await page.goto("/");
  await page.getByRole("link",{name:"Set up my shop",exact:true}).click();
  await page.getByRole("button",{name:"Try a demo workspace"}).click();
  await expect(page.getByRole("heading",{name:"My shop",exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(360);

  await page.getByLabel("Shop name",{exact:true}).fill("Market Road Repairs");
  await page.getByLabel("Business type").selectOption("repair");
  await page.getByLabel("Practice call language").selectOption("English");
  await page.getByLabel("Opening hours",{exact:true}).fill("10 am to 6 pm");
  await page.locator("summary").filter({hasText:"Shop address"}).click();
  await page.getByLabel("Shop address",{exact:true}).fill("Market Road, Hyderabad");
  await page.getByRole("button",{name:"Save shop details"}).click();
  const practiceTitle=page.getByRole("heading",{name:"Practice a call"});
  await expect(practiceTitle).toBeFocused();
  const scenario=page.getByLabel("Practice scenario");
  await page.getByRole("button",{name:"Show practice call"}).click();
  const transcript=page.getByRole("article",{name:"Sample conversation"});
  await expect(transcript).toContainText("10 am to 6 pm");
  await expect(transcript).toContainText("Market Road, Hyderabad");
  await expect(transcript.getByRole("button",{name:"Save practice request"})).toHaveCount(0);
  await scenario.selectOption("unknown");
  await page.getByRole("button",{name:"Show practice call"}).click();
  await expect(transcript).toContainText("someone can confirm");
  await transcript.getByRole("button",{name:"Save practice request"}).click();
  const sampleRequest=page.getByRole("article").filter({hasText:"Sample customer"});
  await expect(sampleRequest).toBeVisible();
  await expect(sampleRequest.getByRole("button",{name:"Open WhatsApp draft"})).toHaveCount(0);

  await page.getByRole("button",{name:"Add request",exact:true}).click();
  const dialog=page.getByRole("dialog",{name:"Add request",exact:true});
  await dialog.getByLabel("Customer name").fill("Rekha");
  await dialog.getByLabel("Phone number").fill("9876543210");
  await dialog.getByLabel("What do they need?").fill("Check a special repair before pickup");
  const yesterdayInIndia=new Date(Date.now()+19_800_000-86_400_000).toISOString().slice(0,16);
  await dialog.getByLabel("Callback date and time (India time)").fill(yesterdayInIndia);
  await dialog.getByRole("checkbox",{name:"They agreed to a WhatsApp message"}).check();
  await dialog.getByRole("button",{name:"Save request",exact:true}).click();
  await expect(dialog).toBeHidden();
  const request=page.getByRole("article").filter({hasText:"Rekha"});
  await expect(request.getByText("Overdue",{exact:true})).toBeVisible();
  await expect(request.getByRole("button",{name:"Call customer",exact:true})).toHaveCount(0);
  await request.getByRole("button",{name:"Open WhatsApp draft"}).click();
  const draftDialog=page.getByRole("dialog",{name:"Open WhatsApp draft"});
  const draft=await draftDialog.getByRole("link",{name:"Open WhatsApp draft"}).getAttribute("href");
  const url=new URL(draft!);
  expect(url.origin).toBe("https://wa.me");
  expect(url.pathname).toBe("/919876543210");
  expect(url.searchParams.get("text")).toContain("Market Road Repairs");
  expect(url.searchParams.get("text")).not.toContain("Check a special repair");
  await draftDialog.getByRole("button",{name:"Close dialog"}).click();
  await expect(draftDialog).toBeHidden();
  await expect(sampleRequest).toHaveCount(0);

  await request.getByRole("button",{name:"Stop contacting",exact:true}).click();
  const stop=page.getByRole("dialog",{name:"Stop contacting this number?"});
  await stop.getByRole("button",{name:"Stop contacting",exact:true}).click();
  await expect(stop).toBeHidden();
  await expect(page.getByRole("heading",{name:"Customer requests"})).toBeFocused();
  await page.getByRole("button",{name:"Completed",exact:true}).click();
  await expect(request.getByText("Do not contact",{exact:true})).toBeVisible();
  await expect(request.getByRole("button",{name:"Open WhatsApp draft"})).toHaveCount(0);
  await page.getByLabel("Shop page language").selectOption("Telugu");
  await expect(page.getByRole("heading",{name:"నా దుకాణం"})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(360);
});

test("live dialing stays disabled after a caller ID outage and requires a fresh check",async ({page})=>{
  await page.goto("/signup");
  await page.getByRole("button",{name:"Try a demo workspace"}).click();
  await expect(page).toHaveURL(/\/workspace/);
  const number="+919999999998";
  const caller="+918888888887";
  await page.route(url=>url.pathname==="/api/live" && url.searchParams.get("capabilities")==="1",route=>
    route.fulfill({json:{enabled:true,canManageRecipients:true,numbers:[number]}}));
  let recovered=false;
  await page.route("**/api/live/caller-ids",route=>recovered ? route.fulfill({json:{callerIds:[caller],defaultCallerId:caller}}) :
    route.fulfill({status:503,json:{error:"Could not check the calling connection."}}));
  await page.goto("/workspace/agents");
  await page.getByRole("button",{name:"Place live test call"}).click();
  const dialog=page.getByRole("dialog",{name:"Place a live test call"});
  await dialog.getByLabel("Contact name").fill("Pilot customer");
  await dialog.getByRole("checkbox").check();
  await expect(dialog.getByText("Couldn’t check your caller ID.",{exact:false})).toBeVisible();
  const dial=dialog.getByRole("button",{name:"Place real call"});
  await expect(dial).toBeDisabled();
  recovered=true;
  await dialog.getByRole("button",{name:"Retry caller ID check"}).click();
  await expect(dialog.getByLabel("Contact name")).toBeFocused();
  await expect(dialog.getByText(`Calling from ${caller}.`)).toBeVisible();
  await expect(dial).toBeDisabled();
  await dialog.getByRole("checkbox").check();
  await expect(dial).toBeEnabled();
});

test("shop setup opens after email confirmation from a clean sign-in tab",async ({page,context})=>{
  const email=`shop-signup-${crypto.randomUUID()}@example.test`;
  const password="example-shop-602-passphrase";
  expect((await page.request.post("/api/auth/signup",{data:{name:"Owner",email,password}})).ok()).toBe(true);
  await context.clearCookies();
  await page.goto("/");
  await page.getByRole("link",{name:"Set up my shop",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Create your workspace"})).toBeVisible();
  await page.route("**/api/auth/signup",route=>route.fulfill({json:{user:null,message:"Confirm your email."}}));
  await page.getByLabel("Your name").fill("Owner");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button",{name:"Create account"}).click();
  await expect(page.getByRole("status")).toContainText("Your shop setup will open");
  const login=await context.newPage();
  await login.goto(new URL("/login",page.url()).href);
  await login.getByLabel("Email address").fill(email);
  await login.getByLabel("Password").fill(password);
  await login.getByRole("button",{name:"Sign in",exact:true}).click();
  await expect(login).toHaveURL(/\/workspace\/shop$/);
  await expect(login.getByRole("heading",{name:"My shop",exact:true})).toBeVisible();
});

test("a stale shop request cannot open a contact draft after another action records an opt-out",async ({page})=>{
  await page.goto("/signup?next=%2Fworkspace%2Fshop");
  await page.getByRole("button",{name:"Try a demo workspace"}).click();
  await expect(page.getByRole("heading",{name:"My shop",exact:true})).toBeVisible();
  expect((await page.request.post("/api/workspace",{data:{type:"shop.save",shop:{name:"Market Shop",kind:"retail",language:"English"}}})).ok()).toBe(true);
  const saved=await page.request.post("/api/workspace",{data:{type:"shop.request.add",name:"Ravi",phone:"9876543210",request:"Check an item",permissionToMessage:true}});
  expect(saved.ok()).toBe(true);
  const state=await saved.json();
  await page.reload();
  const shortcut=page.getByRole("button",{name:"Open WhatsApp draft"});
  await expect(shortcut).toBeVisible();
  expect((await page.request.post("/api/workspace",{data:{type:"shop.request.update",id:state.shopRequests[0].id,status:"opted-out"}})).ok()).toBe(true);
  await shortcut.click();
  await expect(page.getByText(/Contact permission could not be confirmed/)).toBeVisible();
  await expect(page.getByRole("dialog",{name:"Open WhatsApp draft"})).toHaveCount(0);
});
