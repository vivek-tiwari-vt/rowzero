import { expect, test } from "@playwright/test";
import { arrive, readyTeam } from "./support/app";

test("filter the orders by a chart, open one, change a value and put it back", async ({ page }) => {
  test.slow();
  const slug = await readyTeam(page);
  await arrive(page, slug, 1000);
  await page.goto(`/app/orders?ws=${slug}`);

  const trouble = page.locator("figure[data-chart]").filter({ hasText: "What kind of trouble" });
  const summary = page.getByText(/in this table · .* flagged/);
  const before = await summary.innerText();
  const firstProblem = trouble.locator("button[data-mark]").first();
  await expect(firstProblem).toHaveText(/\d[\d,]* · \$[\d,]+/);
  await firstProblem.click();
  const chosen = page.getByRole("status").filter({ hasText: / chosen/ });
  await expect(chosen).toBeVisible();
  await expect(summary).not.toHaveText(before);

  await page.locator("main [data-order] button").first().click();
  await expect(page).toHaveURL(/order=/);
  await page.getByRole("button", { name: "Change a value" }).click();
  const slider = page.locator("input[type=range]").first();
  const putBack = page.getByRole("button", { name: "Put back" });
  await expect(putBack).toBeDisabled();
  const own = await slider.inputValue();
  await slider.focus();
  await slider.press((await slider.inputValue()) === (await slider.getAttribute("max")) ? "Home" : "End");
  const answer = page.getByRole("status").filter({ hasText: /^With .+, this would / });
  await expect(answer).toBeVisible();
  await putBack.click();
  await expect(answer).toHaveCount(0);
  await expect(slider).toHaveValue(own);
});
