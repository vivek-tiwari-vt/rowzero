import { expect, test } from "@playwright/test";
import { readyTeam, untilOneWaits } from "./support/app";

test("the stop switch says so everywhere, holds approving back, and releases", async ({ page }) => {
  const slug = await readyTeam(page);
  await untilOneWaits(page, slug);
  await page.goto(`/app/automations?ws=${slug}`);
  await page.getByRole("button", { name: "Stop everything" }).click();
  const strip = page.getByText("Everything is stopped: no fix starts by itself.");
  await expect(strip).toBeVisible();

  await page.goto(`/app/inbox?ws=${slug}`);
  await expect(strip).toBeVisible();
  // On a phone the order opens from the list.
  const approve = page.getByRole("button", { name: /^Approve/ });
  if (!(await approve.isVisible())) await page.locator("main li button").first().click();
  await expect(approve).toBeDisabled();
  await page.goto(`/app/automations?ws=${slug}`);
  await page.getByRole("button", { name: "Start again" }).first().click();
  await expect(strip).toHaveCount(0);
});
