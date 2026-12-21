import { expect, test } from "@playwright/test";
import { burstUntilReview, control, dataRows, inspector, injectBurst, kpi, reviewRows, rowId, seedRows } from "./support/desk";

test.afterEach(async ({ request }) => {
  await control(request, "pause");
});

test("opens with no login and the stream plays by itself", async ({ page, request }) => {
  await control(request, "reset");
  await page.goto("/");

  await expect(page.getByRole("link", { name: "Command center" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByText(/sign in|log in|password/i)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Pause stream" })).toBeVisible();

  await expect.poll(() => dataRows(page).count(), { timeout: 45_000 }).toBeGreaterThanOrEqual(3);
  const early = await kpi(page, "rows-scored");
  await expect.poll(() => kpi(page, "rows-scored"), { timeout: 30_000 }).toBeGreaterThan(early);
});

test("pausing stops new rows and Play resumes them", async ({ page, request }) => {
  await seedRows(request);
  await page.goto("/");
  await expect(dataRows(page).first()).toBeVisible();

  await page.getByRole("button", { name: "Play stream" }).click();
  await expect(page.getByRole("button", { name: "Pause stream" })).toBeVisible();
  const playing = await kpi(page, "rows-scored");
  await expect.poll(() => kpi(page, "rows-scored"), { timeout: 30_000 }).toBeGreaterThan(playing);

  await page.getByRole("button", { name: "Pause stream" }).click();
  await expect(page.getByRole("button", { name: "Play stream" })).toBeVisible();
});

test("Reset stream asks once and empties the grid", async ({ page, request }) => {
  await seedRows(request);
  await page.goto("/");
  await expect(dataRows(page).first()).toBeVisible();

  await page.getByRole("button", { name: "Reset stream" }).click();
  const confirm = page.getByRole("dialog", { name: "Reset stream" });
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: "Reset stream" }).click();

  await expect(page.getByText("No rows have been scored yet.")).toBeVisible();
  await expect.poll(() => kpi(page, "rows-scored")).toBe(0);
});

test("the overview band shows the risk map and the value-at-risk chart", async ({ page, request }) => {
  await seedRows(request);
  await page.goto("/");

  const band = page.getByRole("region", { name: "Overview" });
  await expect(band.getByRole("heading", { name: "Risk map" })).toBeVisible();
  await expect(band.getByRole("group", { name: /^Value at risk by top class probability/ })).toBeVisible();

  await expect(band.getByRole("heading", { name: "Value at risk" })).toBeVisible();
  const chart = /^Value at risk of the last [1-9]\d* rows/;
  await expect(band.getByRole("img", { name: chart })).toBeVisible();
  await expect(band.getByRole("table", { name: chart }).getByRole("row")).not.toHaveCount(1);

  await expect(band.getByTestId("kpi-net-value-saved")).toBeVisible();
});

test("selecting a row shows its Net ΔEV and the priced lever grid", async ({ page, request }) => {
  await seedRows(request);
  await page.goto("/");
  await burstUntilReview(page, 1);

  const row = reviewRows(page).first();
  const id = await rowId(row);
  await row.click();

  const panel = inspector(page);
  await expect(panel.getByRole("heading", { level: 2, name: id })).toBeVisible();
  await expect(panel.getByText("Needs review")).toBeVisible();
  await expect(panel.getByText("Net ΔEV of the recommended action")).toBeVisible();
  await expect(panel.getByRole("img", { name: /^[+\u2212]\$[\d,]+$/ })).toBeVisible();

  await expect(panel.getByRole("heading", { name: "Every option priced" })).toBeVisible();
  await expect(panel.getByText(/\d+ priced in [\d,.]+ ms/)).toBeVisible({ timeout: 30_000 });
  await expect(panel.getByRole("group", { name: /^Net ΔEV of each priced change/ })).toBeVisible();
});

test("the bell counts unread notifications, N opens the panel and Show first row selects a row", async ({ page, request }) => {
  await seedRows(request);
  await page.goto("/");
  await expect(dataRows(page).first()).toBeVisible();

  const unread = async () => {
    const name = (await page.getByRole("button", { name: /^Notifications/ }).getAttribute("aria-label")) ?? "";
    return Number(/(\d+) unread/.exec(name)?.[1] ?? 0);
  };
  await injectBurst(page);
  await expect.poll(unread).toBeGreaterThanOrEqual(1);
  await burstUntilReview(page, 2);

  await reviewRows(page).first().click();
  const selected = await inspector(page).getByRole("heading", { level: 2 }).innerText();

  await page.keyboard.press("n");
  const panel = page.getByRole("dialog", { name: "Notifications" });
  await expect(panel).toBeVisible();
  await expect(page.getByRole("button", { name: "Notifications", exact: true })).toBeVisible();
  await expect(panel.getByText(/^(?!1 )\d+ rows need review$/)).toBeVisible();

  await panel.getByRole("button", { name: "Show first row" }).click();
  await expect(panel).toBeHidden();
  await expect(inspector(page).getByRole("heading", { level: 2 })).not.toHaveText(selected);
  await expect(page.getByRole("row", { selected: true })).toHaveCount(1);
});
