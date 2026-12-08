import { expect, test } from "@playwright/test";

test("a property agent turns practice and consented enquiries into separate visit bookings",async ({page})=>{
  await page.goto("/site-visit-demo");
  await page.getByRole("link",{name:"Set up my property agent"}).click();
  await page.getByRole("button",{name:"Try a demo workspace"}).click();
  const agentEditor=page.getByRole("dialog",{name:"New voice agent"});
  await expect(agentEditor.getByRole("combobox",{name:"Language",exact:true})).toHaveValue("Telugu");
  await agentEditor.getByLabel("Project name").fill("Sample Lake View");
  await agentEditor.getByLabel("Project location").fill("Miyapur, Hyderabad");
  await agentEditor.getByRole("textbox",{name:"Approved project facts",exact:true}).fill("The team shows sample homes by appointment.");
  await agentEditor.getByRole("button",{name:"Create agent"}).click();
  await expect(agentEditor).toBeHidden();

  const agent=page.getByRole("article").filter({hasText:"Sample Lake View"});
  await agent.getByRole("button",{name:"Practice call"}).click();
  const practice=page.getByRole("dialog",{name:"Practice call"});
  await practice.getByLabel("Contact name").fill("Practice Buyer");
  await practice.getByRole("button",{name:"Run simulation"}).click();
  await page.getByRole("button",{name:"View conversation with Practice Buyer"}).click();
  await page.getByRole("link",{name:"Open follow-ups"}).click();
  await expect(page.getByRole("heading",{name:"Property follow-ups"})).toBeVisible();
  const trial=page.getByRole("article").filter({hasText:"Practice Buyer"});
  await expect(trial.getByText("₹80 lakh",{exact:true})).toBeVisible();

  await page.getByRole("button",{name:"Add visit slot"}).click();
  const slot=page.getByRole("dialog",{name:"Add visit slot"});
  const date=new Date(Date.now()+3*86_400_000+19_800_000).toISOString().slice(0,10);
  await slot.getByLabel("Visit time (IST)").fill(`${date}T11:00`);
  await slot.getByRole("button",{name:"Save visit slot"}).click();
  await expect(slot).toBeHidden();

  await trial.getByRole("button",{name:"Update follow-up"}).click();
  const edit=page.getByRole("dialog",{name:"Update follow-up"});
  await edit.getByLabel("Status").selectOption("booked");
  await edit.getByLabel("Visit slot").selectOption({index:1});
  await edit.getByRole("button",{name:"Save follow-up"}).click();
  await expect(edit).toBeHidden();
  await expect(trial.getByText("Visit booked",{exact:true})).toBeVisible();

  await page.getByRole("link",{name:"Instant leads",exact:true}).click();
  await expect(page.getByRole("button",{name:"Customer enquiries"})).toHaveAttribute("aria-pressed","true");
  await page.getByLabel("Voice agent").selectOption({label:"Property enquiry agent"});
  await page.getByLabel("Contact name").fill("Website Buyer");
  await page.getByLabel("Phone number").fill("+12025550103");
  await page.getByRole("checkbox",{name:"The person agreed to receive a callback."}).check();
  await page.getByRole("button",{name:"Save property enquiry"}).click();
  const actual=page.getByRole("article").filter({hasText:"Website Buyer"});
  await expect(actual.getByText("Enquiry",{exact:true})).toBeVisible();
  await expect(page.getByText(/0 of 1 consented enquiry/)).toBeVisible();
  await expect(actual.getByRole("link",{name:"View conversation"})).toHaveCount(0);
  await actual.getByRole("button",{name:"Update follow-up"}).click();
  await edit.getByLabel("Status").selectOption("booked");
  await edit.getByLabel("Visit slot").selectOption({index:1});
  await edit.getByRole("button",{name:"Save follow-up"}).click();
  await expect(edit).toBeHidden();
  await expect(actual.getByText("Visit booked",{exact:true})).toBeVisible();
  await page.setViewportSize({width:360,height:780});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(360);
});

test("the property template survives email confirmation in a new tab",async ({page,context})=>{
  const email=`property-confirm-${crypto.randomUUID()}@example.test`;
  const password="property-template-test-513";
  expect((await page.request.post("/api/auth/signup",{data:{name:"Demo owner",email,password}})).ok()).toBe(true);
  await context.clearCookies();
  await page.goto("/site-visit-demo");
  await page.getByRole("link",{name:"Set up my property agent"}).click();
  await page.route("**/api/auth/signup",route=>route.fulfill({json:{user:null,message:"Confirm your email, then sign in."}}));
  await page.getByLabel("Your name").fill("Demo owner");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button",{name:"Create account"}).click();
  await expect(page.getByRole("status")).toContainText("Your agent draft will be here");

  const signIn=await context.newPage();
  await signIn.goto(new URL("/login",page.url()).href);
  await signIn.getByLabel("Email address").fill(email);
  await signIn.getByLabel("Password").fill(password);
  await signIn.getByRole("button",{name:"Sign in",exact:true}).click();
  const editor=signIn.getByRole("dialog",{name:"New voice agent"});
  await expect(editor.getByLabel("Agent name")).toHaveValue("Property enquiry agent");
  await expect(editor.getByRole("combobox",{name:"Language",exact:true})).toHaveValue("Telugu");
});
