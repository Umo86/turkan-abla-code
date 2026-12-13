import { expect, test } from "@playwright/test";

test("a new visitor sees the marketplace and can search without a preview cookie", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Find and book your next beauty appointment" })).toBeVisible();
  await page.getByRole("button", { name: "Reject non-essential" }).click();
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page).toHaveURL(/\/discover/, { timeout: 60000 });
  await expect(page.getByRole("heading", { level: 1, name: "Find your next appointment" })).toBeVisible();
});
