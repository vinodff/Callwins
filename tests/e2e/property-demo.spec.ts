import { expect, test } from "@playwright/test";

test("the property demo shows example outcomes and leads to the agent template",async ({page})=>{
  await page.setViewportSize({ width:1280,height:900 });
  await page.goto("/");
  await expect(page.getByRole("link",{name:"Try a free practice call"})).toHaveAttribute("href","#builder");
  await page.getByRole("link",{name:"Try a property call"}).click();
  await expect(page).toHaveURL("/site-visit-demo");
  await expect(page.getByText(/No phone rings and no visit is booked/)).toBeVisible();
  await expect(page.getByRole("heading",{name:"Site visit requested"})).toBeVisible();

  const initialChoice=page.getByRole("radio",{name:"Arrange a visit"});
  await initialChoice.focus();
  await initialChoice.press("ArrowRight");
  await expect(page.getByRole("radio",{name:"Call back later"})).toBeChecked();
  await expect(page.getByRole("heading",{name:"Callback requested"})).toBeVisible();
  await expect(page.getByText("Tomorrow at 6 pm",{exact:true})).toBeVisible();
  await page.getByRole("radio",{name:"Verify a price"}).check();
  await expect(page.getByRole("heading",{name:"Price check needed"})).toBeVisible();
  await expect(page.getByText(/don’t have an approved price/)).toBeVisible();
  await page.getByRole("radio",{name:"Stop calling"}).check();
  await expect(page.getByRole("heading",{name:"Opt-out requested"})).toBeVisible();
  const telugu=page.getByRole("button",{name:/Telugu script/});
  await telugu.press("Enter");
  await expect(telugu).toHaveAttribute("aria-pressed","true");
  await expect(page.getByText(/దయచేసి ఈ నంబర్‌కు మళ్లీ కాల్ చేయకండి/)).toHaveAttribute("lang","te");

  await page.setViewportSize({ width:320,height:800 });
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(320);
  await expect(page.getByRole("link",{name:"Set up my property agent"})).toHaveAttribute("href","/signup?next=%2Fworkspace%2Fagents%3Fproperty%3D1");
});
