import { expect, test, type Page } from "@playwright/test";
import { GUIDE_KEY, GUIDE_SEEN, GUIDE_STEPS } from "../src/lib/guide";

const SEEN = { cookies: [], origins: [{ origin: new URL(process.env.E2E_BASE_URL ?? "http://localhost:3000").origin, localStorage: [{ name: GUIDE_KEY, value: GUIDE_SEEN }] }] };

test.use({ storageState: { cookies: [], origins: [] } });

const tour = (page: Page) => page.getByRole("dialog", { name: "Guided tour" });
const path = (page: Page) => new URL(page.url()).pathname;
// The workspace switcher only renders once the workspaces have loaded, which is after the page hydrated.
const hydrated = (page: Page) => expect(page.locator("header button[aria-haspopup='menu']")).toBeVisible();

test("a first visit shows the guide with Next focused", async ({ page }) => {
  await page.goto("/");
  await expect(tour(page)).toBeVisible();
  await expect(tour(page)).toContainText(`1 of ${GUIDE_STEPS.length}`);
  await expect(tour(page).getByRole("button", { name: "Next" })).toBeFocused();
});

test("Next walks every step, the screen follows, and the last button reads Done", async ({ page }) => {
  await page.goto("/");
  const next = tour(page).getByRole("button", { name: /^(Next|Done)$/ });
  for (const [at, step] of GUIDE_STEPS.entries()) {
    await expect(tour(page)).toContainText(`${at + 1} of ${GUIDE_STEPS.length}`);
    await expect(tour(page).getByRole("heading", { name: step.title })).toBeVisible();
    await expect.poll(() => path(page)).toBe(step.route);
    await expect(next).toHaveText(at === GUIDE_STEPS.length - 1 ? "Done" : "Next");
    await next.click();
  }
  await expect(tour(page)).toBeHidden();
});

test("Esc ends the guide and a reload does not bring it back", async ({ page }) => {
  await page.goto("/");
  await expect(tour(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(tour(page)).toBeHidden();
  await page.reload();
  await hydrated(page);
  await expect(tour(page)).toBeHidden();
});

test.describe("after the tour was seen", () => {
  test.use({ storageState: SEEN });

  test("?guide=1 opens it again", async ({ page }) => {
    await page.goto("/?guide=1");
    await expect(tour(page)).toBeVisible();
  });

  test("the Guide button opens it", async ({ page }) => {
    await page.goto("/");
    await hydrated(page);
    await expect(tour(page)).toBeHidden();
    await page.getByRole("button", { name: "Guide" }).click();
    await expect(tour(page)).toBeVisible();
  });
});

test("at 375 px the page does not scroll sideways and the card does not cover the screen", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await expect(tour(page)).toBeVisible();
  const extent = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }));
  expect(extent.scrollWidth, "document scrolls sideways").toBeLessThanOrEqual(extent.innerWidth);
  const card = await tour(page).boundingBox();
  const main = await page.locator("main").boundingBox();
  if (!card || !main) throw new Error("The card or main has no box.");
  const apart = card.y >= main.y + main.height - 0.5 || card.y + card.height <= main.y + 0.5;
  expect(apart, `card ${JSON.stringify(card)} overlaps main ${JSON.stringify(main)}`).toBe(true);
});

test("at 1280 px the card sits bottom left and the stream step outlines the controls", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await expect(tour(page)).toBeVisible();
  const card = await tour(page).boundingBox();
  if (!card) throw new Error("The card has no box.");
  expect(card.x).toBeCloseTo(16, 0);
  expect(card.y + card.height).toBeCloseTo(800 - 16, 0);
  expect(card.width).toBeCloseTo(380, 0);

  await tour(page).getByRole("button", { name: "Next" }).click();
  await tour(page).getByRole("button", { name: "Next" }).click();
  await expect(tour(page)).toContainText("Rows arrive live");
  const marked = page.locator("[data-guide-active]");
  await expect(marked).toHaveCount(1);
  await expect(marked.getByRole("button", { name: "Inject drift burst" })).toBeVisible();
});
