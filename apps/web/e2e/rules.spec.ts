import { expect, test } from "@playwright/test";
import { arrive, readyTeam } from "./support/app";

test("a rule is made, tried on past orders and used on new ones", async ({ page }) => {
  const slug = await readyTeam(page);
  await arrive(page, slug, 15);
  await page.goto(`/app/automations?ws=${slug}`);
  await page.getByRole("button", { name: "Add a rule" }).click();

  const look = page.getByRole("combobox", { name: "What to look at" });
  const atStake = (await look.locator("option").allTextContents()).find((label) => /at stake/i.test(label));
  expect(atStake, "a condition on the amount at stake").toBeTruthy();
  await look.selectOption({ label: atStake! });
  await page.getByRole("combobox", { name: "How to compare" }).selectOption("over");
  await page.getByRole("spinbutton", { name: /^Compared with/ }).fill("0");
  await page.getByRole("combobox", { name: "What to do" }).selectOption("note_only");

  await expect(page.locator("figure[data-chart]").filter({ hasText: /would end up differently/ })).toBeVisible();
  await page.getByRole("button", { name: "Add this rule" }).click();
  await expect(page.getByRole("switch", { name: "Rule 1 is on" })).toBeChecked();

  await arrive(page, slug, 5);
  await page.reload();
  await expect(page.getByText(/^Decided [1-9]\d* /)).toBeVisible();
});
