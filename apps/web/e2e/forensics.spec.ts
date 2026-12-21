import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { control, dataRows, inspector, seedRows, tokenFactoryConnected } from "./support/desk";

let connected = false;

test.beforeAll(async ({ playwright }) => {
  const request = await playwright.request.newContext();
  connected = await tokenFactoryConnected(request);
  await request.dispose();
});

test.afterEach(async ({ request }) => {
  await control(request, "pause");
});

async function openForensics(page: Page, request: APIRequestContext) {
  await seedRows(request);
  await page.goto("/");
  await dataRows(page).first().click();
  await inspector(page).getByRole("tab", { name: "Forensics" }).click();
  await expect(inspector(page).getByRole("tabpanel", { name: "Forensics" })).toBeVisible();
}

test("without a Token Factory key the tab says so and Run forensics is disabled", async ({ page, request }) => {
  test.skip(connected, "Token Factory is connected; the live test covers this run.");
  await openForensics(page, request);

  await expect(inspector(page).getByText("Token Factory is not connected, so forensics cannot run.")).toBeVisible();
  await expect(inspector(page).getByRole("button", { name: "Run forensics" })).toBeDisabled();
  await expect(inspector(page).getByRole("heading", { name: "Findings" })).toHaveCount(0);
  await expect(page.getByRole("group", { name: "Token Factory: not connected" })).toBeVisible();
});

test("with Token Factory connected a brief comes back with verified figures", async ({ page, request }) => {
  test.skip(!connected, "Token Factory is not connected; the not-connected test covers this run.");
  await openForensics(page, request);

  await expect(inspector(page).getByRole("button", { name: "Run forensics" })).toBeEnabled();
  await inspector(page).getByRole("button", { name: "Run forensics" }).click();
  await expect(inspector(page).getByRole("heading", { name: "Findings" })).toBeVisible({ timeout: 180_000 });

  const pill = inspector(page).getByRole("button", { name: /Verified by SQL/ }).first();
  await pill.click();
  await expect(pill).toHaveAttribute("aria-expanded", "true");
  await expect(inspector(page).getByText(/\bSELECT\b/).first()).toBeVisible();
});
