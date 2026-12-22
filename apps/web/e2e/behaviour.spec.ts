import { expect, test, type Page } from "@playwright/test";
import { watchSettling } from "./support/app";

/* What stays in the address, and what keys, Back and dragging do. Reads the demo shop as a guest and changes nothing. */

const firstOrder = (page: Page) => page.locator("main [data-order] button").first();
const orderInAddress = /[?&]order=/;

test("an open order is in the address, survives a reload and closes", async ({ page, isMobile }) => {
  await page.goto("/app/orders");
  await firstOrder(page).click();
  await expect(page).toHaveURL(orderInAddress);
  await page.reload();
  await expect(page.getByRole("button", { name: "Change a value" })).toBeVisible();
  // On a phone Back closes the sheet; with a keyboard, Escape does.
  if (isMobile) await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
  else await page.keyboard.press("Escape");
  await expect(page).not.toHaveURL(orderInAddress);
  await firstOrder(page).click();
  await expect(page).toHaveURL(orderInAddress);
  if (isMobile) {
    await page.goBack();
    await expect(page).not.toHaveURL(orderInAddress);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
});

test("changing the business drops the open order", async ({ page, isMobile }) => {
  test.skip(isMobile, "the sheet covers the switcher on a phone");
  const settled = watchSettling(page);
  await page.goto("/app/orders");
  await firstOrder(page).click();
  await expect(page).toHaveURL(orderInAddress);
  await page.getByRole("button", { name: /^Business:/ }).click();
  await page.locator("ul[aria-label] button:not([aria-current])").first().click();
  await expect(page).toHaveURL(/[?&]ws=/);
  await expect(page).not.toHaveURL(orderInAddress);
  // Only once the new business has answered can an error be missing.
  await settled();
  await expect(page.locator("main [role=alert]")).toHaveCount(0);
});

test("the menu's links keep the business", async ({ page, isMobile }) => {
  await page.goto("/app?ws=fintech_checkout");
  const menu = page.getByRole("navigation", { name: isMobile ? "Main pages" : "Pages" });
  await expect(menu.getByRole("link").first()).toBeVisible();
  for (const link of await menu.getByRole("link").all()) await expect(link).toHaveAttribute("href", /ws=fintech_checkout/);
});

test("on Needs your OK the letter a sends nothing and j moves on", async ({ page, isMobile }) => {
  test.skip(isMobile, "keys");
  await page.goto("/app/inbox");
  await expect(page.getByRole("button", { name: /^Approve/ })).toBeVisible();
  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET") sent.push(`${request.method()} ${request.url()}`);
  });
  await page.keyboard.press("a");
  await page.keyboard.press("j");
  await expect(page).toHaveURL(orderInAddress);
  expect(sent).toEqual([]);
});

test("Results keeps its range in the address", async ({ page }) => {
  await page.goto("/app/results");
  const choices = page.getByRole("main").getByRole("group").locator("button[aria-pressed]");
  await choices.nth(1).click();
  const name = await choices.nth(1).innerText();
  await page.reload();
  await expect(page.getByRole("main").getByRole("group").locator("button[aria-pressed=true]").first()).toHaveText(name);
});

test("the chart builder draws every figure, grouping and shape, and keeps the choice over a reload", async ({ page }) => {
  test.setTimeout(240_000);
  const refused: string[] = [];
  page.on("response", (response) => {
    if (response.url().includes("/query/") && response.status() >= 400) refused.push(response.url());
  });
  const settled = watchSettling(page);
  await page.goto("/app/ask");
  const builder = page.getByRole("region", { name: "Build a chart" });
  const choice = (name: string) => builder.getByRole("combobox", { name });
  const measure = choice("Which figure");
  const grouped = choice("Grouped how");
  // A chart and a plain table both hold their rows in a table; an empty, waiting or failed one has none.
  const drawn = async (what: string) => {
    await settled();
    await expect(builder.locator("tbody tr").first(), what).toBeAttached();
    await expect(page.locator("main [role=alert]"), what).toHaveCount(0);
  };
  const each = async (name: string) => {
    const values = await choice(name).locator("option").evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).value));
    expect(values.length, name).toBeGreaterThan(1);
    for (const value of values) {
      await choice(name).selectOption(value);
      await drawn(`${name}: ${value}`);
    }
  };

  await expect(measure).toBeVisible();
  await settled();
  await each("Which figure");
  await measure.selectOption("at_stake_usd");
  await each("Grouped how");
  await grouped.selectOption("problem");
  await each("Drawn as");

  const last = await grouped.locator("option").last().getAttribute("value");
  await grouped.selectOption(last!);
  await expect(page).toHaveURL(/chart=/);
  await page.reload();
  await expect(grouped).toHaveValue(last!);
  await drawn("after the reload");
  expect(refused).toEqual([]);
});

test("a written screen that was not saved says so", async ({ page }) => {
  await page.goto("/app/ask?screen=new");
  await expect(page.getByText("A written screen is kept only once it is saved.")).toBeVisible();
});

test("the menu and the side panel take a new width, and the menu's is remembered", async ({ page, isMobile }) => {
  test.skip(isMobile, "nothing to drag on a phone");
  await page.goto("/app/orders");
  const width = (selector: string) => page.locator(selector).first().evaluate((element) => element.getBoundingClientRect().width);
  const drag = async (name: string, by: number) => {
    const handle = page.getByRole("separator", { name });
    const box = (await handle.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, 400);
    await page.mouse.down();
    await page.mouse.move(box.x + by, 400, { steps: 8 });
    await page.mouse.up();
  };
  await expect(firstOrder(page)).toBeVisible();
  const menu = "nav[aria-label=Pages]";
  const before = await width(menu);
  await drag("Menu width", 60);
  await expect.poll(() => width(menu)).toBeGreaterThan(before + 20);
  const dragged = await width(menu);
  await page.reload();
  await expect.poll(() => width(menu)).toBeCloseTo(dragged, -1);

  await firstOrder(page).click();
  const panel = "aside[tabindex='-1']";
  await expect(page.locator(panel)).toBeVisible();
  const narrow = await width(panel);
  await drag("Panel width", -120);
  await expect.poll(() => width(panel)).toBeGreaterThan(narrow + 60);
  await page.locator(panel).focus();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("separator", { name: "Panel width" })).toHaveCount(0);
});

test("on a touch screen every field's words are 16 px, so an iPhone does not zoom in", async ({ page, isMobile }) => {
  test.skip(!isMobile, "only phones zoom into a field");
  const settled = watchSettling(page);
  await page.goto("/app/ask");
  await expect(page.getByRole("combobox", { name: "Which figure" })).toBeVisible();
  await settled();
  const sizes = await page
    .locator("input:not([type=checkbox], [type=radio], [type=range]):visible, select:visible, textarea:visible")
    .evaluateAll((fields) => fields.map((field) => parseFloat(getComputedStyle(field).fontSize)));
  expect(sizes.length).toBeGreaterThan(0);
  expect(sizes.filter((size) => size < 16)).toEqual([]);
});
