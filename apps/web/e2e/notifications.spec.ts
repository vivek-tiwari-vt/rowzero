import { expect, test } from "@playwright/test";
import { readyTeam, untilOneWaits } from "./support/app";

test("a notification arrives and is read", async ({ page }) => {
  const slug = await readyTeam(page);
  await page.goto(`/app/results?ws=${slug}`);
  const bell = page.getByRole("button", { name: /^Notifications/ });
  await expect(bell).toBeVisible();
  await untilOneWaits(page, slug);
  await expect(bell).toHaveAccessibleName(/\d+ unread/);
  await bell.click();
  const list = page.getByRole("dialog", { name: "Notifications" });
  await expect(list.getByRole("listitem").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(list).toHaveCount(0);
  await expect(bell).toHaveAccessibleName("Notifications");
});
