import { expect, test } from "@playwright/test";
import { burstUntilReview, control, dataRows, grid, inspector, kpi, reviewRows, rowId, seedRows } from "./support/desk";

test.afterEach(async ({ request }) => {
  await control(request, "pause");
});

test("a changed What if lever is priced by the worker", async ({ page, request }) => {
  await seedRows(request);
  await page.goto("/");
  await dataRows(page).first().click();

  const whatIf = inspector(page).locator("section").filter({ has: page.getByRole("heading", { name: "What if", exact: true }) });
  const lever = whatIf.getByRole("combobox").first();
  await expect(lever).toBeEnabled();
  const current = await lever.inputValue();
  const other = (await lever.locator("option").allTextContents()).find((option) => option !== current);
  expect(other, "the lever offers a second option").toBeDefined();
  await lever.selectOption(other as string);

  await expect(whatIf.getByText("Risk after")).toBeVisible();
  await expect(whatIf.getByText(/^\d+%$/)).toBeVisible();
  await expect(whatIf.getByText(/^[+\u2212]\$[\d,]+$|^\$0$/)).toBeVisible();
  await expect(whatIf.getByText(/Scored in [\d,.]+ ms on the worker/)).toBeVisible();
});

test("Approve and execute moves the row to Approved and raises the totals", async ({ page, request }) => {
  await seedRows(request);
  await page.goto("/");
  await burstUntilReview(page, 1);

  const row = reviewRows(page).first();
  const id = await rowId(row);
  await row.click();
  await expect(inspector(page).getByRole("heading", { level: 2, name: id })).toBeVisible();

  const executed = await kpi(page, "executed");
  const saved = await kpi(page, "net-value-saved");
  await inspector(page).getByRole("button", { name: "Approve and execute" }).click();

  const approved = dataRows(page).filter({ has: page.getByText(id, { exact: true }) });
  await expect(approved).toContainText("Approved");
  await expect.poll(() => kpi(page, "executed")).toBe(executed + 1);
  await expect.poll(() => kpi(page, "net-value-saved")).toBeGreaterThanOrEqual(saved);
});

test("Enter with focus on the grid approves the selected row", async ({ page, request }) => {
  await seedRows(request);
  await page.goto("/");
  await burstUntilReview(page, 1);

  const row = reviewRows(page).first();
  const id = await rowId(row);
  await row.click();
  await expect(inspector(page).getByRole("heading", { level: 2, name: id })).toBeVisible();
  await expect(grid(page)).toBeFocused();

  const executed = await kpi(page, "executed");
  await page.keyboard.press("Enter");

  await expect(dataRows(page).filter({ has: page.getByText(id, { exact: true }) })).toContainText("Approved");
  await expect.poll(() => kpi(page, "executed")).toBe(executed + 1);
});

test("Override and teach adds an anchor", async ({ page, request }) => {
  await seedRows(request);
  await page.goto("/");
  await dataRows(page).first().click();

  await page.getByRole("button", { name: "Show policy panel" }).click();
  const count = page.getByTestId("anchor-count");
  const anchors = async () => {
    const [, enabled, total] = /(\d+)\s*of\s*(\d+)\s*on/.exec((await count.textContent()) ?? "") ?? [];
    return { enabled: Number(enabled), total: Number(total) };
  };
  await expect(count).toHaveText(/\d+\s*of\s*\d+\s*on/);
  const before = await anchors();

  await page.getByRole("button", { name: "Override and teach" }).click();
  const correct = page.getByRole("combobox", { name: "Correct class" });
  const current = await correct.inputValue();
  const other = (await correct.locator("option").allTextContents()).find((option) => option !== current);
  await correct.selectOption(other as string);
  await page.getByRole("button", { name: "Teach", exact: true }).click();

  await expect(page.getByText(/Holdout Macro-F1 went from/)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/anchors are now in use/)).toBeVisible();
  await expect.poll(anchors).toEqual({ enabled: before.enabled + 1, total: before.total + 1 });
});
