import { expect, test, type Page } from "@playwright/test";

// Exercise real form validation up to the first server request. These tests
// must never create accounts or send codes to a configured auth project.
async function adult(page: Page) {
  await page.locator('[name="bday-day"]').selectOption("14");
  await page.locator('[name="bday-month"]').selectOption({index: 7});
  await page.locator('[name="bday-year"]').selectOption("1990");
}
test.beforeEach(async ({page}) => {
  await page.route("**/api/auth/check-availability", route =>
    route.fulfill({status: 503, json: {error: "Try again"}}));
});

test("customer signup validates consent and preserves a booking through a retry", async ({page}) => {
  await page.goto("/customer?mode=register&redirect=%2Fbook%2Fsalon%3Fbook%3D1");
  const form = page.locator("form").filter({has: page.locator("#customer-register-email")});
  await form.locator("#customer-register-first-name").fill("Sam");
  await form.locator("#customer-register-email").fill("customer@example.test");
  await adult(page);
  await form.locator('button[type="submit"]').click();
  await expect(page.locator("#customer-register-consent-error")).toBeVisible();
  await page.locator("#customer-register-consent").check();
  const check = page.waitForRequest("**/api/auth/check-availability");
  await form.locator('button[type="submit"]').click();
  expect((await check).postDataJSON()).toEqual({email: "customer@example.test"});
  await expect(page.getByText("Try again", {exact: true}).first()).toBeVisible();
  await expect(page.locator("#customer-register-first-name")).toHaveValue("Sam");
  await expect(page).toHaveURL(/redirect=/);
});

test("business starts passwordless signup with country, mobile and age", async ({page}) => {
  await page.goto("/business/start?plan=small");
  await page.locator("#business-country").click();
  await page.locator("#business-country-list-GB").click();
  const form = page.locator("form").filter({has: page.locator("#business-mobile")});
  await form.locator('[autocomplete="given-name"]').fill("Sam");
  await form.locator('[autocomplete="family-name"]').fill("Smith");
  await form.locator('[type="email"]').fill("owner@example.test");
  await form.locator("#business-mobile").fill("7700900123");
  await adult(page);
  await page.locator("#business-terms").check();
  const check = page.waitForRequest("**/api/auth/check-availability");
  await form.locator('button[type="submit"]').click();
  expect((await check).postDataJSON()).toMatchObject({email: "owner@example.test", accountType: "business"});
  await expect(page).toHaveURL(/plan=small/);
  await expect(form.locator('[type="password"]')).toHaveCount(0);
});

test("switching sign-in and registration keeps the email and explains the booking return", async ({page}) => {
  await page.goto("/customer?redirect=%2Fbook%2Fsalon%3Fbook%3D1");
  await page.locator("#customer-login-email").fill("return@example.test");
  await page.getByRole("button", {name:"Sign up", exact:true}).click();
  await expect(page.locator("#customer-register-email")).toHaveValue("return@example.test");
  await expect(page.getByText(/return to your selected appointment/)).toBeVisible();
  await page.locator("#customer-register-email").fill("changed@example.test");
  await page.locator('button[aria-pressed="false"]').filter({hasText:"Sign in"}).click();
  await expect(page.locator("#customer-login-email")).toHaveValue("changed@example.test");
});

for (const portal of ["business", "customer"]) {
  test(portal + " sign-in keeps the email and offers a retry if account lookup fails", async ({page}) => {
    await page.goto(portal === "business" ? "/business/login" : "/customer");
    const email = page.locator("#" + portal + "-login-email");
    await email.fill("returning@example.test");
    const check = page.waitForRequest("**/api/auth/check-availability");
    await email.press("Enter");
    expect((await check).postDataJSON()).toEqual({ email: "returning@example.test" });
    await expect(page.locator("form [role=alert]").first()).toBeVisible();
    await expect(email).toBeEnabled();
    await expect(email).toHaveValue("returning@example.test");
    await expect(page.locator("#" + portal + "-login-code")).toHaveCount(0);
  });
}
