import { expect, test } from "@playwright/test";

test("a new visitor sees the marketplace and can search without a preview cookie", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Find your glow." })).toBeVisible();
  await page.getByRole("button", { name: "Reject non-essential" }).click();
  await expect(page.locator(".studio-hero img")).toHaveCount(1);
  const dates = page.locator("#home-search-date");
  await expect(dates.locator("option")).toHaveCount(15);
  const day = await dates.selectOption({ index: 2 });
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page).toHaveURL(/\/discover/, { timeout: 60000 });
  expect(new URL(page.url()).searchParams.get("date")).toBe(day[0]);
  await expect(page.getByRole("heading", { level: 1, name: "Find your next appointment" })).toBeVisible();
});
