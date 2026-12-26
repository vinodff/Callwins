import { expect, test } from "@playwright/test";

function samplePdf() {
  const content="BT /F1 12 Tf 30 760 Td (Upload your resume from Settings.) Tj ET";
  const objects=[
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    "<< /Length "+content.length+" >>\nstream\n"+content+"\nendstream",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf="%PDF-1.4\n";
  let offsets="0000000000 65535 f \n";
  objects.forEach((object,i)=>{
    offsets+=String(pdf.length).padStart(10,"0")+" 00000 n \n";
    pdf+=(i+1)+" 0 obj\n"+object+"\nendobj\n";
  });
  return Buffer.from(pdf+"xref\n0 6\n"+offsets+"trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n"+pdf.length+"\n%%EOF\n");
}

test("product owner imports PDF text, reviews changed pricing and restores an earlier answer",async({page})=>{
  await page.setViewportSize({width:375,height:810});
  const signup=await page.request.post("/api/auth/signup",{data:{
    name:"Knowledge owner",email:"kb-"+crypto.randomUUID()+"@example.test",password:"knowledge-fixture-321",
  }});
  expect(signup.ok()).toBe(true);
  const result=await page.request.post("/api/workspace",{data:{
    type:"agent.save",name:"Mera QA",language:"Telugu",voice:"Mira",brief:"Answer product questions.",
    product:{name:"Example",language:"Telugu",answers:{overview:"Practice on desktop.",pricing:"₹199 for a short session."}},
  }});
  expect(result.ok()).toBe(true);
  await page.goto("/workspace/agents");
  const open=page.getByRole("button",{name:/^Knowledge/});
  await open.click();
  const dialog=page.getByRole("dialog",{name:/Mera QA · Knowledge/});
  await dialog.getByLabel("Import a PDF or text file").setInputFiles({name:"User guide.pdf",mimeType:"application/pdf",buffer:samplePdf()});
  const text=dialog.getByLabel("Review or paste text");
  await expect(text).toHaveValue(/Upload your resume from Settings/);
  await text.fill((await text.inputValue())+"\nPrice is ₹499.");
  await dialog.getByRole("button",{name:"Save document"}).click();
  await expect(dialog.getByRole("heading",{name:"Review pricing"})).toBeVisible();
  await expect(dialog.getByText(/Latest source text/)).toBeVisible();
  await dialog.getByLabel("Verified answer in Telugu").fill("గంటకి ₹499.");
  await dialog.getByRole("button",{name:"Approve answer"}).click();
  await expect(dialog.getByRole("heading",{name:"Approved pricing"})).toBeVisible();
  await page.reload();
  await open.click();
  await expect(dialog.getByText(/Current answer · గంటకి ₹499/)).toBeVisible();
  await dialog.getByRole("button",{name:"Restore previous answer"}).click();
  await expect(dialog.getByText("Saved revision 3.")).toBeVisible();
  await dialog.getByText("1 searchable passages").click();
  await expect(dialog.getByText("Upload your resume from Settings.")).toBeVisible();
  await dialog.getByRole("button",{name:"Remove",exact:true}).click();
  await expect(dialog.getByRole("heading",{name:"Review pricing"})).toBeVisible();
  await dialog.getByRole("button",{name:"Keep current"}).click();
  await expect(dialog.getByText("Saved revision 5.")).toBeVisible();
  await expect(dialog.getByRole("button",{name:"Restore source"})).toBeVisible();
  await dialog.getByRole("button",{name:"Restore source"}).click();
  await expect(dialog.getByRole("heading",{name:"User guide.pdf"})).toBeVisible();
  expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
});

test("a verified fixed pilot loads the WhatsApp choice before confirmation and honors opt-out",async({page})=>{
  const phone="+919000000001",callerId="+919000000002";
  const signup=await page.request.post("/api/auth/signup",{data:{
    name:"Pilot owner",email:"pilot-"+crypto.randomUUID()+"@example.test",password:"pilot-fixture-321",
  }});
  expect(signup.ok()).toBe(true);
  const result=await page.request.post("/api/workspace",{data:{
    type:"agent.save",name:"Pilot QA",language:"Telugu",voice:"Mira",brief:"Answer product questions.",
    product:{name:"Example",language:"Telugu",answers:{overview:"Practice on desktop."}},
  }});
  const agentId=(await result.json()).agents[0].id;
  const choices:boolean[]=[];
  await page.route(/\/api\/live(?:\?|$)/,route=>{
    if (route.request().method()==="POST") {
      choices.push(route.request().postDataJSON().whatsapp);
      return route.fulfill({status:409,json:{error:"Simulated test only"}});
    }
    return route.fulfill({json:{enabled:true,canManageRecipients:true,fixedRecipient:true,numbers:[phone],calls:[],
      callActions:{whatsapp:false,convoWins:true,visits:false}}});
  });
  await page.route("**/api/live/caller-ids",route=>route.fulfill({json:{callerIds:[callerId],defaultCallerId:callerId}}));
  const gate=Promise.withResolvers<void>();
  await page.route("**/api/live/convowins?agent=*",async route=>{
    await gate.promise;
    await route.fulfill({json:{connected:true,website:"https://example.test/",sender:"1234",agentId,recipient:"0001"}});
  });
  await page.goto("/workspace/agents");
  await page.getByRole("button",{name:"Place live test call"}).click();
  const modal=page.getByRole("dialog");
  const confirm=modal.getByRole("checkbox",{name:/I have permission/});
  await expect(confirm).toBeDisabled();
  gate.resolve();
  const offer=modal.getByRole("checkbox",{name:/via ConvoWins/});
  await expect(offer).toBeChecked();
  await modal.getByLabel("Contact name").fill("Pilot QA");
  await confirm.check();
  await offer.uncheck();
  await expect(confirm).not.toBeChecked();
  await confirm.check();
  await modal.getByRole("button",{name:"Place real call"}).click();
  await expect(modal.getByText("Simulated test only")).toBeVisible();
  expect(choices).toEqual([false]);
});

test("operators choose the team time zone and explicitly enable message consent on each live dial",async ({page})=>{
  const phone="+12025550123",staff="+919999999999",callerId="+12025550124";
  await page.route(/\/api\/live(?:\?|$)/,route=>{
    expect(route.request().method()).toBe("GET");
    return route.fulfill({json:{enabled:true,canManageRecipients:true,fixedRecipient:true,numbers:[phone],calls:[],
      callActions:{whatsapp:false,convoWins:true,visits:false}}});
  });
  await page.route("**/api/live/caller-ids",route=>route.fulfill({json:{callerIds:[callerId],defaultCallerId:callerId}}));
  await page.route("**/api/live/convowins?agent=*",route=>route.fulfill({json:{connected:true,website:"https://example.test/"}}));
  let settings={number:"",days:[1,2,3,4,5],start:"09:00",end:"17:00",timeZone:"Asia/Kolkata",callbacks:false};
  await page.route("**/api/live/handoff?*",route=>{
    if(route.request().method()==="POST") settings=route.request().postDataJSON();
    return route.fulfill({json:{settings,enabled:true,lines:[staff],requests:[]}});
  });
  await page.goto("/signup");
  await page.getByRole("button",{name:"Try a demo workspace"}).click();
  await expect(page).toHaveURL(/\/workspace/);
  await page.goto("/workspace/agents");
  await page.getByRole("button",{name:"Team transfers & callbacks"}).click();
  const modal=page.getByRole("dialog");
  await modal.getByLabel("Verified team line").selectOption(staff);
  await modal.getByLabel("Team time zone").selectOption("Asia/Dubai");
  await modal.getByLabel(/Collect callback/).check();
  await modal.getByRole("button",{name:"Save team settings"}).click();
  await expect(modal.getByText("Team settings saved.")).toBeVisible();
  expect(settings).toMatchObject({number:staff,callbacks:true,timeZone:"Asia/Dubai"});
  await page.keyboard.press("Escape");
  await page.getByRole("button",{name:"Place live test call"}).click();
  const offer=modal.getByRole("checkbox",{name:/via ConvoWins/});
  await expect(offer).toBeVisible();
  await expect(offer).not.toBeChecked();
  const confirm=modal.getByRole("checkbox",{name:/I have permission/});
  await confirm.check();
  await offer.check();
  await expect(confirm).not.toBeChecked();
  await expect(modal.getByRole("button",{name:"Place real call"})).toBeDisabled();
});
