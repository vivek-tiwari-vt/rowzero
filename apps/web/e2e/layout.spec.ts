import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { control, dataRows, inspector, seedRows } from "./support/desk";

const SCREENSHOTS = path.join(path.dirname(fileURLToPath(import.meta.url)), "screenshots");
const HEIGHT = 900;
const WIDTHS = [900, 1280, 1440];
const THEMES = ["dark", "light"] as const;

const ROUTES = [
  { path: "/", name: "command-center", ready: (page: Page) => dataRows(page).first() },
  { path: "/arena", name: "arena", ready: (page: Page) => page.getByRole("button", { name: "Run benchmark" }) },
  { path: "/connect", name: "connect", ready: (page: Page) => page.getByRole("heading", { name: "Add a table, or an image of one" }) },
  { path: "/finops", name: "finops", ready: (page: Page) => page.getByRole("heading", { name: "Preemption drill" }) },
];

test.beforeAll(async ({ playwright }) => {
  const request = await playwright.request.newContext();
  await seedRows(request);
  await request.dispose();
});

test.afterAll(async ({ playwright }) => {
  const request = await playwright.request.newContext();
  await control(request, "pause");
  await request.dispose();
});

for (const route of ROUTES) {
  for (const width of WIDTHS) {
    for (const theme of THEMES) {
      test(`${route.path} fits ${width} px in the ${theme} theme`, async ({ page }) => {
        const errors: string[] = [];
        page.on("console", (message) => {
          if (message.type() === "error") errors.push(message.text());
        });
        page.on("pageerror", (error) => errors.push(error.message));

        await page.setViewportSize({ width, height: HEIGHT });
        await page.goto(route.path);
        await expect(route.ready(page)).toBeVisible({ timeout: 60_000 });
        if (theme === "light") {
          await page.getByRole("button", { name: "Switch to light theme" }).click();
          await expect(page.locator("html")).toHaveClass(/light/);
        }
        await page.evaluate(() => document.fonts.ready);

        const extent = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          scrollHeight: document.documentElement.scrollHeight,
          innerWidth: window.innerWidth,
          innerHeight: window.innerHeight,
        }));
        expect(extent.scrollWidth, "document scrolls sideways").toBeLessThanOrEqual(extent.innerWidth);
        expect(extent.scrollHeight, "document scrolls vertically").toBeLessThanOrEqual(extent.innerHeight);
        expect(errors, "console errors").toEqual([]);

        await page.screenshot({ path: path.join(SCREENSHOTS, `${route.name}-${width}-${theme}.png`), fullPage: true });
      });
    }
  }
}

test("with no toast showing, the bottom-right corner belongs to the page", async ({ page }) => {
  await page.goto("/");
  await expect(dataRows(page).first()).toBeVisible();
  await expect(page.getByRole("region", { name: "Recent notifications" }).getByRole("listitem")).toHaveCount(0);
  const covered = await page.evaluate(() => document.elementFromPoint(window.innerWidth - 40, window.innerHeight - 40)?.closest(".toast-stack") != null);
  expect(covered, "the empty toast stack takes clicks").toBe(false);
});

test("at 375 px every toolbar control and tab is on screen and the overview band scrolls inside itself", async ({ page }) => {
  const WIDTH = 375;
  await page.setViewportSize({ width: WIDTH, height: 812 });
  await page.goto("/");
  await expect(dataRows(page).first()).toBeVisible();

  const inside = async (target: Locator) => {
    await expect(target).toBeVisible();
    const box = await target.boundingBox();
    if (!box) throw new Error("No box.");
    expect(box.x, `${target} left edge`).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, `${target} right edge`).toBeLessThanOrEqual(WIDTH);
    return box;
  };
  const lastMode = await inside(page.getByRole("radio", { name: /^Autonomous/ }));
  const toggle = await inside(page.getByRole("button", { name: "Overview", exact: true }));
  expect(Math.abs(lastMode.y + lastMode.height / 2 - (toggle.y + toggle.height / 2)), "mode control and Overview share a row").toBeLessThan(2);
  for (const name of ["Show policy panel", "Inject drift burst", "Reset stream"]) await inside(page.getByRole("button", { name }));
  for (const name of ["Command center", "Arena", "Connect data", "FinOps"]) await inside(page.getByRole("navigation", { name: "Screens" }).getByRole("link", { name, exact: true }));
  await expect(page.getByText("A live risk desk")).toBeHidden();

  const band = page.locator("#overview");
  await expect.poll(() => band.evaluate((node) => node.scrollWidth - node.clientWidth), "the band scrolls").toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth), "document scrolls sideways").toBeLessThanOrEqual(WIDTH);
  const lastTile = band.getByRole("heading").last();
  await lastTile.scrollIntoViewIfNeeded();
  await inside(lastTile);

  await page.getByRole("button", { name: "Reset stream" }).click();
  const dialog = page.getByRole("dialog", { name: "Reset stream" });
  await inside(dialog);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
});

test("at 900 px the inspector is a sheet that its close button and Escape both close", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: HEIGHT });
  await page.goto("/");
  await expect(dataRows(page).first()).toBeVisible();
  await expect(inspector(page)).toHaveCount(0);

  await dataRows(page).first().click();
  await expect(inspector(page)).toBeVisible();
  await page.getByRole("button", { name: "Close inspector" }).click();
  await expect(inspector(page)).toHaveCount(0);

  await dataRows(page).first().click();
  await expect(inspector(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(inspector(page)).toHaveCount(0);
});
