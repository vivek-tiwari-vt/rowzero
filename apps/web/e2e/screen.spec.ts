import { expect, test } from "@playwright/test";
import { arrive, readyTeam, watchSettling } from "./support/app";

test("ask for a ready-made screen and keep it", async ({ page }) => {
  const slug = await readyTeam(page);
  await arrive(page, slug, 20);
  await page.goto(`/app/ask?ws=${slug}`);
  const first = page.getByRole("region", { name: "Ready-made screens" }).getByRole("link").first();
  const name = (await first.innerText()).trim();
  await first.click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(page.locator("figure[data-chart], table").first()).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("link", { name })).toHaveCount(2);
});

test("a ready-made screen's own filter changes its chart and is kept after Refresh", async ({ page }) => {
  const slug = await readyTeam(page);
  // Enough orders for more than one kind of trouble, so that choosing one leaves some out.
  await arrive(page, slug, 200);
  const settled = watchSettling(page);
  await page.goto(`/app/ask?ws=${slug}`);
  await page.getByRole("link", { name: "What to look at first" }).click();
  const filter = page.getByRole("combobox", { name: /^Show only/ });
  const chart = page.locator("main figure[data-chart]").first();
  await expect(filter).toBeVisible();
  await settled();
  const all = (await chart.textContent())!;
  await filter.selectOption({ index: 1 });
  const chosen = await filter.inputValue();
  // The loading card reads differently too, so wait for the new figures before comparing.
  await settled();
  await expect(chart).not.toHaveText(all);
  await page.getByRole("button", { name: "Refresh" }).click();
  await settled();
  await expect(filter).toHaveValue(chosen);
});
