import { expect, test } from "@playwright/test";
import { ApiError, mutate, prepareShopContact } from "../../lib/domain";
import { missedCallerName, type ShopRequest, type Workspace } from "../../lib/types";

test("a mobile shop owner sets up a practice call and follows up only on the permitted channel",async ({page})=>{
  await page.setViewportSize({width:360,height:780});
  await page.goto("/");
  await page.getByRole("link",{name:"Set up my shop",exact:true}).click();
  await page.getByRole("button",{name:"Try a demo workspace"}).click();
  await expect(page.getByRole("heading",{name:"My shop",exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(360);

  await page.getByLabel("Shop name",{exact:true}).fill("Market Road Repairs");
  await page.getByLabel("Business type").selectOption("repair");
  await page.getByLabel("Shop call language").selectOption("English");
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
  await scenario.selectOption("price");
  await page.getByRole("button",{name:"Show practice call"}).click();
  await expect(transcript).toContainText("What do you need it to cover?");
  await expect(transcript).toContainText("Yes, please call me after five.");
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

test("a real workspace owner can link an agent to approved shop facts",async ({page})=>{
  const email=`shop-knowledge-${crypto.randomUUID()}@example.test`;
  const signup=await page.request.post("/api/auth/signup",{data:{name:"Shop owner",email,password:"fixture-owner-password-321"}});
  expect(signup.ok()).toBe(true);
  expect((await page.request.post("/api/workspace",{data:{type:"shop.save",shop:{name:"Market Road Repairs",kind:"repair",language:"Telugu"}}})).ok()).toBe(true);
  await page.goto("/workspace/agents");
  await page.getByRole("button",{name:"New agent"}).click();
  const editor=page.getByRole("dialog",{name:"New voice agent"});
  await editor.getByLabel("Agent name").fill("Repair callback");
  await editor.getByRole("combobox",{name:"Language",exact:true}).selectOption("Telugu");
  await editor.getByLabel("Call brief").fill("Ask the customer about their repair and what they need.");
  await editor.getByLabel("Use property project facts").check();
  await editor.getByLabel("Use my shop facts on live calls").check();
  await expect(editor.getByLabel("Use property project facts")).not.toBeChecked();
  await editor.getByRole("button",{name:"Create agent"}).click();
  await expect(editor).toBeHidden();
  const card=page.getByRole("article").filter({hasText:"Repair callback"});
  await expect(card.getByText("Market Road Repairs")).toBeVisible();
  await page.reload();
  await card.getByRole("button",{name:"Edit Repair callback"}).click();
  await expect(page.getByRole("dialog").getByLabel("Use my shop facts on live calls")).toBeChecked();
});

test("website details stay in the draft until the shop owner reviews and saves",async ({page})=>{
  await page.setViewportSize({width:360,height:780});
  const email=`shop-import-${crypto.randomUUID()}@example.test`;
  expect((await page.request.post("/api/auth/signup",{data:{name:"Shop owner",email,password:"fixture-import-password-321"}})).ok()).toBe(true);
  const source="https://repair.example.com/services";
  let attempts=0;
  await page.route("**/api/shop/website-import",async route=>{
    expect(route.request().postDataJSON()).toEqual({url:source});
    if (++attempts===1) return route.fulfill({status:503,json:{error:"The website could not be read."}});
    await route.fulfill({json:{pages:[source],facts:{name:{value:"Website name",source},services:{value:"Fan repair",source},priceNotes:{value:"Fan repair from ₹450",source}}}});
  });

  await page.goto("/workspace/shop");
  const name=page.getByRole("textbox",{name:"Shop name"});
  await name.fill("Owner-entered name");
  await page.getByRole("textbox",{name:"Business website"}).fill("repair.example.com/services");
  const find=page.getByRole("button",{name:"Find shop details"});
  await find.click();
  await expect(page.getByRole("region",{name:"Import from a website"}).getByRole("alert")).toContainText("The website could not be read.");
  await find.click();
  const suggestions=page.getByRole("group",{name:"Review website details"});
  await expect(suggestions.getByRole("link",{name:"View source · Services"})).toHaveAttribute("href",source);
  await expect(suggestions.getByRole("checkbox",{name:/Shop name/})).not.toBeChecked();
  await expect(suggestions.getByRole("checkbox",{name:/Services/})).toBeChecked();
  await expect(suggestions).toContainText("Still to fill in · Opening hours, Shop address");
  await suggestions.getByRole("button",{name:"Apply selected details"}).click();
  await expect(name).toHaveValue("Owner-entered name");
  await expect(page.getByRole("textbox",{name:"Services"})).toHaveValue("Fan repair");
  const readWorkspace=async ()=>((await (await page.request.get("/api/workspace")).json()) as Workspace);
  expect((await readWorkspace()).shop).toBeUndefined();
  await page.getByRole("button",{name:"Save shop details"}).click();
  await expect(page.getByRole("heading",{name:"Owner-entered name"})).toBeVisible();
  const {shop}=await readWorkspace();
  expect(shop).toMatchObject({name:"Owner-entered name",services:"Fan repair",priceNotes:"Fan repair from ₹450",hours:"",address:""});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(360);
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

test("an owner connects a forwarding line and handles a new missed-call alert from another workspace page",async ({page})=>{
  await page.setViewportSize({width:360,height:780});
  await page.goto("/signup");
  await page.getByRole("button",{name:"Try a demo workspace"}).click();
  await expect(page).toHaveURL(/\/workspace/);
  const saved=await page.request.post("/api/workspace",{data:{type:"shop.save",shop:{name:"Repair Corner",kind:"repair",language:"Telugu"}}});
  const state=await saved.json() as Workspace;
  const assigned="+918000000014";
  let destination:string|null=null;
  let configured=false;
  let emailAlerts=false;
  await page.route("**/api/shop/inbound-setup",route=>{
    if (route.request().method()==="POST") emailAlerts=route.request().postDataJSON().emailAlerts;
    return route.fulfill({json:{destination,configured,emailAvailable:true,emailAlerts}});
  });
  await page.route(url=>url.pathname==="/api/workspace",route=>{
    const params=new URL(route.request().url()).searchParams;
    if (params.has("shopContact")) return route.fulfill({json:prepareShopContact(state,params.get("shopContact"),params.get("channel"))});
    if (route.request().method()==="POST") {
      try {mutate(state,route.request().postDataJSON());}
      catch (error) {
        if (error instanceof ApiError) return route.fulfill({status:error.status,json:{error:error.message}});
        throw error;
      }
    }
    return route.fulfill({json:state});
  });
  await page.goto("/workspace/shop");
  const setup=page.getByRole("region",{name:"Missed-call answering"});
  await expect(page.getByText("Calling setup needed",{exact:true})).toBeVisible();
  await expect(setup).toContainText("assign an incoming number");
  await expect(setup).not.toContainText(assigned);
  destination=assigned;
  await setup.getByRole("button",{name:"Refresh setup"}).click();
  await expect(setup).toContainText("finish connecting");
  await expect(setup).not.toContainText("From a second phone");
  configured=true;
  await setup.getByRole("button",{name:"Refresh setup"}).click();
  await expect(setup).toContainText("when busy or unanswered");
  await expect(setup).toContainText("Waiting for the first call");
  const email=setup.getByRole("checkbox",{name:"Email me about missed calls"});
  await email.check();
  await expect(setup.getByText("Email preference saved.")).toBeVisible();
  await setup.getByRole("button",{name:"Refresh setup"}).click();
  await expect(email).toBeChecked();

  await page.goto("/workspace");
  await expect(page.getByRole("link",{name:"Review missed calls"})).toHaveCount(0);
  const createdAt=new Date().toISOString();
  const missed:ShopRequest={id:crypto.randomUUID(),name:missedCallerName,request:"Does the shop repair induction stoves?",phone:"+919999999970",
    source:"missed-call",createdAt,ownerAlertAt:createdAt,inboundVersion:1,incomingDestination:assigned,status:"open",permissionToCall:true,permissionToMessage:false};
  const hidden:ShopRequest={...missed,id:crypto.randomUUID(),phone:undefined,permissionToCall:false,request:"Please check Saturday opening hours"};
  const silent:ShopRequest={...hidden,id:crypto.randomUUID(),createdAt:new Date(Date.now()+15_000).toISOString(),ownerAlertAt:undefined,request:"The caller did not leave a message."};
  state.shopRequests=[silent,missed,hidden];
  await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
  const inboxLink=page.getByRole("link",{name:"Review missed calls"});
  await expect(inboxLink).toBeVisible();
  await inboxLink.click();
  const inbox=page.getByRole("region",{name:"Customer requests"});
  await expect(inbox.getByRole("button",{name:"Missed calls",exact:true})).toHaveAttribute("aria-pressed","true");
  await expect(inbox.getByRole("article").first()).toContainText(missed.request);
  await expect(setup).toContainText("A call reached this line");
  const anonymous=inbox.getByRole("article").filter({hasText:hidden.request});
  await expect(anonymous.getByRole("heading",{name:"Unknown caller"})).toBeVisible();
  await expect(anonymous.getByRole("button",{name:"Call customer"})).toHaveCount(0);
  hidden.inboundVersion=2;
  hidden.request="Please confirm the Saturday hours for a repair pickup.";
  await anonymous.getByRole("button",{name:"Mark as seen"}).click();
  await expect(page.getByText("This caller added information.",{exact:false})).toBeVisible();
  await expect(inbox.getByText(hidden.request,{exact:true})).toBeVisible();
  const refreshedAnonymous=inbox.getByRole("article").filter({hasText:hidden.request});
  await refreshedAnonymous.getByRole("button",{name:"Mark as seen"}).click();
  await expect(page.getByText("1 new missed call",{exact:true})).toBeVisible();
  const caller=inbox.getByRole("article").filter({hasText:missed.request});
  await expect(caller).toContainText("asked for a callback");
  await expect(caller.getByRole("button",{name:"Open WhatsApp draft"})).toHaveCount(0);
  await caller.getByRole("button",{name:"Call customer"}).click();
  const dial=page.getByRole("dialog",{name:"Call customer"});
  await expect(dial.getByRole("link",{name:"Call customer"})).toHaveAttribute("href",`tel:${missed.phone}`);
  missed.permissionToCall=false;
  await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
  await expect(dial).toHaveCount(0);
  await expect(caller.getByRole("button",{name:"Call customer"})).toHaveCount(0);
  await caller.getByRole("button",{name:"Mark done"}).click();
  await expect(page.getByText("1 new missed call",{exact:true})).toHaveCount(0);
  await inbox.getByRole("button",{name:"Completed",exact:true}).click();
  await expect(caller.getByRole("button",{name:"Reopen"})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(360);
});
