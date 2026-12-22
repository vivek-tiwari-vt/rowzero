import { expect, test } from "@playwright/test";

test("a first visitor goes from the front page to an approved fix and its receipt", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto("/");
  await page.getByRole("link", { name: "Run it live" }).first().click();
  await expect(page).toHaveURL(/\/watch/);
  await expect(page.getByRole("heading", { level: 1, name: "Watch it work" })).toBeVisible();

  const approve = page.getByRole("button", { name: /^Approve/ });
  const next = page.getByRole("button", { name: "Next", exact: true });
  const receipt = page.getByRole("heading", { name: "What was sent" });
  // The shop is shared: the other project may answer the same order first, and then another one is taken.
  await expect(async () => {
    await page.goto("/watch");
    await expect(async () => {
      if (await next.isVisible()) await next.click();
      await expect(approve).toBeEnabled({ timeout: 1000 });
    }).toPass({ timeout: 60_000 });
    await approve.click();
    await expect(async () => {
      if (await next.isVisible()) await next.click();
      await expect(receipt).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 20_000 });
  }).toPass({ timeout: 200_000 });
  await expect(page.getByText("Nothing was sent.")).toHaveCount(0);
});
