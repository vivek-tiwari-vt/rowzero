import { expect, test, type Page } from "@playwright/test";
import { API_URL, WORKSPACE } from "./support/env";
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

test("a finished run is stored: the screen reopens on it and lists each run, newest first", async ({ page, request }) => {
  const stored = await request.get(`${API_URL}/workspaces/${WORKSPACE}/arena/runs`);
  expect(stored.ok(), "GET arena/runs").toBe(true);
  const before = ((await stored.json()) as unknown[]).length;
  const finished = { timeout: 240_000 };
  const showing = page.getByText(/^Showing the run from \d{1,2} \w{3} \d{4}, \d\d:\d\d UTC$/);
  const past = page.getByRole("table", { name: "Stored benchmark runs, newest first" });
  const runAt = async (budget: string) => {
    await page.getByRole("radio", { name: budget, exact: true }).click();
    await page.getByRole("button", { name: "Run benchmark" }).click();
    await expect(showing).toBeHidden();
    await expect(lane(page, "RowZero").getByText("Done", { exact: true })).toBeVisible(finished);
  };

  const rolling = ["Rolling Macro-F1", "Cumulative net saved"].map((name) => page.getByRole("heading", { name }));

  await page.goto("/arena");
  await runAt("4");
  for (const heading of rolling) await expect(heading).toBeVisible();

  await page.reload();
  await expect(showing).toBeVisible();
  await expect(lane(page, "Cold-start XGBoost").getByText("Done", { exact: true })).toBeVisible();
  await expect(lane(page, "RowZero").getByText("Done", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Past runs" })).toBeVisible();
  await expect(past.getByRole("button")).toHaveCount(before + 1);
  for (const heading of rolling) await expect(heading).toHaveCount(0);

  await runAt("8");
  for (const heading of rolling) await expect(heading).toBeVisible();
  await expect(past.getByRole("button")).toHaveCount(before + 2);
  const rows = past.getByRole("button");
  await expect(past.getByRole("row").nth(1).getByRole("cell", { name: "8", exact: true })).toBeVisible();
  await expect(past.getByRole("row").nth(2).getByRole("cell", { name: "4", exact: true })).toBeVisible();
  await expect(rows.first()).toHaveAttribute("aria-pressed", "true");

  await rows.nth(1).click();
  await expect(rows.nth(1)).toHaveAttribute("aria-pressed", "true");
  await expect(rows.first()).toHaveAttribute("aria-pressed", "false");
  await expect(showing).toBeVisible();
  for (const heading of rolling) await expect(heading).toHaveCount(0);
});
