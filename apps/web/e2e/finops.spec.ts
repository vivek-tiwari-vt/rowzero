import { expect, test } from "@playwright/test";
import { control, seedRows } from "./support/desk";

test.afterEach(async ({ request }) => {
  await control(request, "pause");
});

test("the latency histogram fills from scored rows and the preemption drill reports a recovery time", async ({ page, request }) => {
  await seedRows(request);
  await page.goto("/finops");

  const histogram = "GPU latency per decision, rows per latency range";
  await expect(page.getByRole("img", { name: histogram, exact: true })).toBeVisible();
  await expect(page.getByRole("table", { name: histogram }).getByRole("row")).not.toHaveCount(1);
  await expect(page.getByText(/P50 and P95 are computed from these \d+ rows/)).toBeVisible();

  await page.getByRole("button", { name: "Simulate preemption" }).click();
  await expect(page.getByText(/^[\d,.]+ ms to recover$/)).toBeVisible({ timeout: 60_000 });
  const drill = page.locator("section").filter({ has: page.getByRole("heading", { name: "Preemption drill" }) });
  await expect(drill.getByText("Total recovery")).toBeVisible();
  await expect(drill.getByText("Checkpoint store")).toBeVisible();
});
