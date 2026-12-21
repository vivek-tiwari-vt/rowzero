import { expect, test, type Page } from "@playwright/test";
import { tokenFactoryConnected } from "./support/desk";

const lane = (page: Page, name: string) =>
  page.locator("section").filter({ has: page.getByRole("heading", { name, exact: true }) });

test("the benchmark runs at the smallest anchor budget and fills every chart", async ({ page, request }) => {
  const connected = await tokenFactoryConnected(request);
  await page.goto("/arena");
  await expect(page.getByRole("button", { name: "Run benchmark" })).toBeEnabled();

  await page.getByRole("radio", { name: "4", exact: true }).click();
  await expect(page.getByRole("radio", { name: "4", exact: true })).toBeChecked();
  await page.getByRole("button", { name: "Run benchmark" }).click();

  const finished = { timeout: 240_000 };
  for (const name of ["Cold-start XGBoost", "RowZero"]) {
    const tile = lane(page, name);
    await expect(tile.getByText("Done", { exact: true })).toBeVisible(finished);
    await expect(tile).toContainText("Net saved");
    await expect(tile.getByText(/^\d\.\d{2}$/)).toBeVisible();
    await expect(tile.getByText(/^[\d,.]+ ms$/)).toBeVisible();
  }

  const llm = lane(page, "CSV-in-prompt LLM");
  if (connected) await expect(llm.getByText("Done", { exact: true })).toBeVisible(finished);
  else {
    await expect(llm.getByText("Skipped", { exact: true })).toBeVisible(finished);
    await expect(llm).toContainText("not connected");
  }

  const macroF1 = page.getByRole("table", { name: "Rolling Macro-F1 of each lane over the test rows" });
  await expect(macroF1.getByRole("cell", { name: /^\d\.\d{2}$/ }).first()).toBeAttached();

  const latency = page.getByRole("table", { name: "P95 latency per row for each lane" });
  await expect(latency.getByRole("row", { name: /^Cold-start XGBoost [\d,.]+ ms$/ })).toBeAttached();
  await expect(latency.getByRole("row", { name: /^RowZero [\d,.]+ ms$/ })).toBeAttached();

  const completed = connected ? ["Cold-start XGBoost", "CSV-in-prompt LLM", "RowZero"] : ["Cold-start XGBoost", "RowZero"];
  for (const name of completed) {
    const label = `${name} confusion matrix, true class by predicted class`;
    await expect(page.getByRole("img", { name: label })).toBeVisible();
    await expect(page.getByRole("table", { name: label }).getByRole("cell", { name: /^Rows \d+/ }).first()).toBeAttached();
  }
  if (!connected) await expect(page.getByRole("img", { name: /^CSV-in-prompt LLM confusion matrix/ })).toHaveCount(0);
});
