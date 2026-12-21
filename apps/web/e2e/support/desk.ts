import { expect, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { API_URL, WORKSPACE } from "./env";

type StreamAction = "start" | "pause" | "reset" | "inject_anomaly_burst";

export async function control(request: APIRequestContext, action: StreamAction) {
  const response = await request.post(`${API_URL}/workspaces/${WORKSPACE}/stream/control`, { data: { action, speed_ms: 900 } });
  expect(response.ok(), `stream control ${action}`).toBe(true);
}

/** An empty, paused stream with one burst scored: the page then opens on its rows and does not auto-start. */
export async function seedRows(request: APIRequestContext) {
  await control(request, "reset");
  await control(request, "inject_anomaly_burst");
}

export async function tokenFactoryConnected(request: APIRequestContext): Promise<boolean> {
  const response = await request.get(`${API_URL}/health`);
  expect(response.ok(), "GET /health").toBe(true);
  const body = (await response.json()) as { nebius_token_factory: { connected: boolean } };
  return body.nebius_token_factory.connected;
}

export const grid = (page: Page) => page.getByRole("grid", { name: "Decisions" });
export const dataRows = (page: Page) => grid(page).getByRole("row").filter({ hasNot: page.getByRole("columnheader") });
export const reviewRows = (page: Page) => dataRows(page).filter({ hasText: "Needs review" });
export const inspector = (page: Page) => page.getByRole("complementary", { name: "Inspector" });
export const rowId = (row: Locator) => row.getByRole("gridcell").first().innerText();

const figure = (text: string | null) => {
  if (text === null) throw new Error("The figure has no accessible name.");
  const value = Number(text.replace(/[$,]/g, "").replace("\u2212", "-"));
  if (Number.isNaN(value)) throw new Error(`Not a figure: ${text}`);
  return value;
};

export type Kpi = "rows-scored" | "at-risk" | "executed" | "net-value-saved";

export async function kpi(page: Page, name: Kpi): Promise<number> {
  const odometer = page.getByTestId(`kpi-${name}`).getByRole("img", { name: /^\u2212?\$?[\d,]+$/ });
  return figure(await odometer.getAttribute("aria-label"));
}

export async function injectBurst(page: Page) {
  const scored = await kpi(page, "rows-scored");
  const finished = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/stream/control"));
  await page.getByRole("button", { name: "Inject drift burst" }).click();
  expect((await finished).ok(), "drift burst").toBe(true);
  await expect.poll(() => kpi(page, "rows-scored")).toBeGreaterThan(scored);
}

/** Injects bursts until `wanted` rows show Needs review; the stream's zero-day rows are where they come from. */
export async function burstUntilReview(page: Page, wanted: number) {
  for (let attempt = 0; attempt < 12 && (await reviewRows(page).count()) < wanted; attempt++) await injectBurst(page);
  await expect(reviewRows(page).nth(wanted - 1)).toBeVisible();
}
