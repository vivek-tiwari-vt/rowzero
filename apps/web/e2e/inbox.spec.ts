import { expect, test } from "@playwright/test";
import { readyTeam, untilOneWaits } from "./support/app";

test("from Home to Needs your OK, and one fix approved there", async ({ page }) => {
  const slug = await readyTeam(page);
  await untilOneWaits(page, slug);
  await page.goto(`/app?ws=${slug}`);
  await page.getByRole("button", { name: "Review the first" }).click();
  await expect(page).toHaveURL(/\/app\/inbox\?.*order=/);
  await expect(page.getByRole("heading", { level: 1, name: "Needs your OK" })).toBeVisible();
  await page.getByRole("button", { name: /^Approve/ }).click();
  await expect(page.getByText(/^Approved: /)).toBeVisible();
});
