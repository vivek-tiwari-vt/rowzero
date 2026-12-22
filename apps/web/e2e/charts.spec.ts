import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * The motion of the charts, on the kit page. The production build has no /kit, so these run against a dev server:
 * `E2E_BASE_URL=http://localhost:3000 npx playwright test charts.spec.ts`. Frame times are looked at by hand.
 */
test.use({ reducedMotion: "no-preference", viewport: { width: 1440, height: 900 } });

test.beforeEach(async ({ page }) => {
  const response = await page.goto("/kit");
  test.skip(response?.status() === 404, "the kit page exists only on a dev server");
  await page.evaluate(() => document.fonts.ready);
});

const LINES = "With 8 examples RowZero scores 66 and XGBoost 51";
const BINS = "Most orders are judged with over 70 in 100 certainty";
const LIVE = "Money at stake grows with each order that may go wrong";

const figure = (page: Page, name: string) => page.getByRole("figure", { name, exact: true });
const motion = (page: Page) => page.getByRole("region", { name: "Motion sample" });
const movingLine = (page: Page) => motion(page).getByRole("figure", { name: "Orders on a moving line" });
/** The line itself, not the area or a joint to a name. */
const stroke = (card: Locator) => card.locator('[data-plot] svg g[data-color] path[fill="none"]').first();
const otherNumbers = (page: Page) => page.getByRole("button", { name: "Show other numbers" });
const points = (card: Locator) => card.getByRole("group", { name: /Arrow keys/ });

/** Scrolls the chart in and waits for it to have drawn. */
async function seen(card: Locator) {
  await card.scrollIntoViewIfNeeded();
  await expect(card.locator("[data-draw]").first()).toHaveAttribute("data-draw", "done");
}

/** The x in the middle of an element, in page pixels. */
const middle = async (target: Locator) => {
  const box = (await target.boundingBox())!;
  return box.x + box.width / 2;
};

/** Records every animation or transition that starts inside a chart from now on. */
const listen = (page: Page, event: "animationstart" | "transitionstart") =>
  page.evaluate((type) => {
    const started: string[] = [];
    Object.assign(window, { started });
    document.addEventListener(
      type,
      (e) => {
        if (!(e.target as Element).closest("[data-chart]")) return;
        started.push((e as AnimationEvent).animationName ?? (e as TransitionEvent).propertyName);
      },
      true,
    );
  }, event);
const started = (page: Page) => page.evaluate(() => (window as unknown as { started: string[] }).started);

/** The `d` of a line on each frame for `ms`; `press` clicks "Show other numbers" at those moments. */
function record(line: Locator, ms: number, press: readonly number[]) {
  return line.evaluate(
    (path, { ms, press }) =>
      new Promise<{ at: number; d: string; presses: number }[]>((resolve) => {
        const button = [...document.querySelectorAll("button")].find((one) => one.textContent === "Show other numbers")!;
        const frames = [{ at: 0, d: path.getAttribute("d")!, presses: 0 }];
        let presses = 0;
        const from = performance.now();
        const tick = () => {
          const at = performance.now() - from;
          frames.push({ at, d: path.getAttribute("d")!, presses });
          if (presses < press.length && at >= press[presses]) {
            button.click();
            presses += 1;
          }
          if (at < ms) requestAnimationFrame(tick);
          else resolve(frames);
        };
        requestAnimationFrame(tick);
      }),
    { ms, press },
  );
}

/** The height of each recorded line at 20 places across the plot, so shapes with other points can be compared. */
const heights = (page: Page, shapes: string[]) =>
  page.evaluate((all) => {
    const svg = document.body.appendChild(document.createElementNS("http://www.w3.org/2000/svg", "svg"));
    const path = svg.appendChild(document.createElementNS("http://www.w3.org/2000/svg", "path"));
    const result = all.map((d) => {
      path.setAttribute("d", d);
      const length = path.getTotalLength();
      const along = Array.from({ length: 801 }, (_, i) => path.getPointAtLength((length * i) / 800));
      const [from, to] = [along[0].x, along[800].x];
      return Array.from({ length: 20 }, (_, i) => {
        const x = from + ((to - from) * (i + 0.5)) / 20;
        return along.reduce((best, one) => (Math.abs(one.x - x) < Math.abs(best.x - x) ? one : best)).y;
      });
    });
    svg.remove();
    return result;
  }, shapes);
const apart = (a: number[], b: number[]) => a.reduce((sum, y, i) => sum + Math.abs(y - b[i]), 0) / a.length;
/** The share of the way one frame may go. A frame that took twice as long may go twice as far; a jump goes all the way. */
const furthest = (frames: readonly { at: number }[], i: number) => Math.min(0.9, 0.45 * Math.max(1, (frames[i].at - frames[i - 1].at) / 17));
const curves = (d: string) => d.split("C").length;

test("charts draw once, and all of it has stopped 800 ms after they are first seen", async ({ page }) => {
  await page.reload();
  await page.locator("[data-chart]").first().waitFor();
  const late = await page.evaluate(() =>
    document
      .getAnimations()
      .filter((one) => (one.effect as KeyframeEffect).target?.closest("[data-chart]"))
      .map((one) => Number(one.effect!.getComputedTiming().endTime))
      .filter((end) => Number.isFinite(end) && end > 800),
  );
  expect(late).toEqual([]);
  // On the clock of the last chart in view to begin: a slow machine makes them begin late, never draw longer.
  await expect.poll(() => page.locator('[data-chart] [data-draw="wait"]').evaluateAll((all) => all.filter((one) => one.getBoundingClientRect().top < innerHeight - 40 && one.getBoundingClientRect().bottom > 0).length)).toBe(0);
  await page.waitForTimeout(1000);
  const unfinished = await page.evaluate(
    () =>
      [...document.querySelectorAll("[data-chart] [data-draw]")].filter((one) => {
        const box = one.getBoundingClientRect();
        return box.height > 0 && box.top < innerHeight - 40 && box.bottom > 0 && one.getAttribute("data-draw") !== "done";
      }).length,
  );
  expect(unfinished).toBe(0);
});

test("a line glides to new numbers from where it is", async ({ page }) => {
  await seen(movingLine(page));
  const frames = await record(stroke(movingLine(page)), 800, [0]);
  const first = frames.findIndex((frame) => frame.d !== frames[0].d);
  expect(first).toBeGreaterThan(0);
  const final = frames.at(-1)!;
  expect(curves(final.d), "the number of points changes").not.toBe(curves(frames[0].d));
  const [was, at, end] = await heights(page, [frames[0].d, frames[first].d, final.d]);
  expect(apart(at, was)).toBeLessThan(furthest(frames, first) * apart(end, was));
  expect(frames.find((frame) => frame.at >= frames[first].at + 350)!.d).toBe(final.d);
});

test("pressed twice, the line turns round without a jump", async ({ page }) => {
  await seen(movingLine(page));
  const line = stroke(movingLine(page));
  const start = (await line.getAttribute("d"))!;
  await otherNumbers(page).click();
  await page.waitForTimeout(600);
  const other = (await line.getAttribute("d"))!;
  await otherNumbers(page).click();
  await page.waitForTimeout(600);
  const frames = await record(line, 800, [0, 100]);
  const shapes = await heights(page, frames.map((frame) => frame.d));
  const [toOther, toStart] = await heights(page, [other, start]);
  for (let i = 1; i < frames.length; i += 1) {
    const target = frames[i].presses === 1 ? toOther : toStart;
    expect(apart(shapes[i], shapes[i - 1]), `frame ${i}`).toBeLessThanOrEqual(furthest(frames, i) * apart(target, shapes[i - 1]) + 2);
  }
});

test("rows that change places do not grow again", async ({ page }) => {
  const card = motion(page).getByRole("figure", { name: "Fixes change places" });
  await seen(card);
  await listen(page, "animationstart");
  await otherNumbers(page).click();
  await page.waitForTimeout(500);
  expect(await started(page)).not.toContain("grow-x");
});

test("a new width moves nothing by transition", async ({ page }) => {
  await seen(movingLine(page));
  await page.waitForTimeout(800);
  await listen(page, "transitionstart");
  await page.setViewportSize({ width: 1100, height: 900 });
  await page.waitForTimeout(500);
  expect(await started(page)).toEqual([]);
});

test("full size opens drawn, and no two gradients share a name", async ({ page }) => {
  // An area chart: the card and the dialog each draw a gradient.
  const card = figure(page, "Expected savings peaked at $794 on 24 Sep and ended at $502");
  await seen(card);
  await listen(page, "animationstart");
  await card.hover();
  await card.getByRole("button", { name: "Open full size" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.waitForTimeout(500);
  const names = await started(page);
  for (const drawing of ["draw-x", "grow-x", "pop"]) expect(names).not.toContain(drawing);
  const ids = await page.evaluate(() => [...document.querySelectorAll("linearGradient")].map((one) => one.id));
  expect(ids.length).toBeGreaterThan(1);
  expect(new Set(ids).size).toBe(ids.length);
});

for (const width of [1440, 326]) {
  test(`data that arrives in a waiting card does not shift the page at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await seen(movingLine(page));
    const show = page.getByRole("button", { name: "Show it waiting" });
    await show.click();
    await page.waitForTimeout(500);
    // All shifts count, also those just after the click, which the browser would excuse.
    await page.evaluate(() => {
      const seenShifts = { total: 0 };
      Object.assign(window, { seenShifts });
      new PerformanceObserver((list) => list.getEntries().forEach((entry) => (seenShifts.total += (entry as PerformanceEntry & { value: number }).value))).observe({ type: "layout-shift" });
    });
    await page.getByRole("button", { name: "Show the data" }).click();
    await page.waitForTimeout(1000);
    expect(await page.evaluate(() => (window as unknown as { seenShifts: { total: number } }).seenShifts.total)).toBeLessThan(0.02);
  });
}

/** Where the pointer's parts stand, in page pixels. */
async function pointerParts(card: Locator) {
  const tip = (await card.locator("[data-plot] .shadow-float").boundingBox())!;
  return {
    line: await middle(card.locator(".crosshair")),
    dot: (await card.locator(".trend-dot").first().boundingBox())!,
    pill: await middle(card.locator("[data-plot] .h-pill")),
    tip,
  };
}

/** Where the measured points of the first line are drawn, left to right. */
const measured = (card: Locator) =>
  card.locator("[data-plot] svg circle").evaluateAll((all) =>
    all
      .map((one) => {
        const box = one.getBoundingClientRect();
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      })
      .sort((a, b) => a.x - b.x),
  );

test("line, dot, date and tooltip agree on one point", async ({ page }) => {
  const card = movingLine(page);
  await seen(card);
  const all = await measured(card);
  const plot = (await points(card).boundingBox())!;
  for (const at of [all[3], all[6], all[8]]) {
    await page.mouse.move(at.x + 2, plot.y + plot.height / 2);
    await page.waitForTimeout(400);
    const { line, dot, pill, tip } = await pointerParts(card);
    expect(Math.abs(line - at.x)).toBeLessThanOrEqual(1);
    expect(Math.hypot(dot.x + dot.width / 2 - at.x, dot.y + dot.height / 2 - at.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(pill - at.x)).toBeLessThanOrEqual(1);
    expect(Math.min(Math.abs(tip.x - at.x), Math.abs(tip.x + tip.width - at.x))).toBeCloseTo(16, -0.5);
  }
});

test("the first time, the pointer line is at its place at once", async ({ page }) => {
  const card = movingLine(page);
  await seen(card);
  const at = (await measured(card))[6];
  const plot = (await points(card).boundingBox())!;
  await page.mouse.move(at.x, plot.y + plot.height / 2);
  await card.locator(".crosshair").waitFor({ state: "attached" });
  expect(Math.abs((await middle(card.locator(".crosshair"))) - at.x)).toBeLessThanOrEqual(1);
});

/** Starts counting changes to the chart's still drawing; returns how to read the count. */
async function watchDrawing(drawing: Locator) {
  await drawing.evaluate((svg) => {
    const changes = { count: 0 };
    Object.assign(window, { changes });
    new MutationObserver((list) => (changes.count += list.length)).observe(svg, { subtree: true, childList: true, attributes: true, characterData: true });
  });
  return () => drawing.page().evaluate(() => (window as unknown as { changes: { count: number } }).changes.count);
}

async function sweep(page: Page, over: Locator) {
  const box = (await over.boundingBox())!;
  for (let step = 1; step < 20; step += 1) await page.mouse.move(box.x + (box.width * step) / 20, box.y + box.height / 2, { steps: 3 });
}

test("moving the pointer does not touch the drawing of a time chart", async ({ page }) => {
  const card = movingLine(page);
  await seen(card);
  await page.waitForTimeout(500);
  const changes = await watchDrawing(card.locator("[data-plot] svg").first());
  await sweep(page, points(card));
  expect(await changes()).toBe(0);
});

test("Escape closes the tooltip first and the full-size view second", async ({ page }) => {
  const card = movingLine(page);
  await seen(card);
  await card.hover();
  await card.getByRole("button", { name: "Open full size" }).click();
  const dialog = page.getByRole("dialog");
  await points(dialog).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(dialog.locator(".crosshair")).toBeAttached();
  await page.keyboard.press("Escape");
  await expect(dialog.locator(".crosshair")).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("at 326 px the tooltip stays in the chart and off its line", async ({ page }) => {
  await page.setViewportSize({ width: 326, height: 800 });
  const card = movingLine(page);
  await seen(card);
  const before = (await card.boundingBox())!;
  await points(card).focus();
  await page.keyboard.press("Home");
  for (let point = 0; point < 12; point += 1) {
    await page.waitForTimeout(400);
    const plot = (await card.locator("[data-plot]").boundingBox())!;
    const { line, tip } = await pointerParts(card);
    expect(tip.x).toBeGreaterThanOrEqual(plot.x - 0.5);
    expect(tip.x + tip.width).toBeLessThanOrEqual(plot.x + plot.width + 0.5);
    expect(line < tip.x || line > tip.x + tip.width, `point ${point}`).toBe(true);
    await page.keyboard.press("ArrowRight");
  }
  expect((await card.boundingBox())!.height).toBe(before.height);
});

test("pointing at one bar quiets the other bars, never their words", async ({ page }) => {
  const card = figure(page, BINS);
  await seen(card);
  await card.locator("[data-mark]").nth(3).hover();
  const ink = card.locator("[data-mark]:not([data-on]) [data-ink]").first();
  await expect(ink).toHaveCSS("opacity", "0.45");
  await expect(card.locator("[data-mark][data-on] [data-ink]")).toHaveCSS("opacity", "1");
  const faded = await card.locator("[data-plot] span:not([data-ink]):not(:empty)").evaluateAll((all) => all.filter((one) => getComputedStyle(one).opacity !== "1").length);
  expect(faded).toBe(0);
});

test("a name at a line's end raises its series", async ({ page }) => {
  const card = figure(page, LINES);
  await seen(card);
  await card.locator('[data-plot] span[data-legend="series-1"]').focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(card.locator('[data-plot] g[data-color="series-4"]')).toHaveCSS("opacity", "0.25");
  await expect(card.locator('[data-plot] g[data-color="series-1"]')).toHaveCSS("opacity", "1");
});

test("the live line stands while it is read and catches up after", async ({ page }) => {
  const card = figure(page, LIVE);
  await seen(card);
  await card.getByRole("button", { name: "Stop the feed" }).click();
  const live = card.getByRole("group", { name: /held still/ });
  const line = card.locator("[data-line]");
  await page.waitForTimeout(1700);
  await live.hover();
  const held = await line.getAttribute("d");
  // By keyboard, so the pointer stays on the line.
  await card.getByRole("button", { name: "Five at once" }).focus();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(500);
  expect(await line.getAttribute("d")).toBe(held);
  await page.mouse.move(0, 0);
  await expect.poll(() => line.getAttribute("d")).not.toBe(held);
});

test("at rest the live line changes nothing, and keys read it", async ({ page }) => {
  const card = figure(page, LIVE);
  await seen(card);
  await card.getByRole("button", { name: "Stop the feed" }).click();
  await page.waitForTimeout(2000);
  const changes = await watchDrawing(card.locator("[data-plot] .live-window").locator(".."));
  await page.waitForTimeout(2000);
  expect(await changes()).toBe(0);
  const live = card.getByRole("group", { name: /held still/ });
  await live.focus();
  const said = card.locator('[aria-live="polite"]');
  // The feed may have added orders before it was stopped: the table has the ones on screen, oldest first.
  const names = await card.locator("tbody th").allTextContents();
  await page.keyboard.press("End");
  await expect(said).toContainText(`${names.at(-1)}, `);
  await page.keyboard.press("Home");
  await expect(said).toContainText(`${names[0]}, `);
  await page.keyboard.press("ArrowRight");
  await expect(said).toContainText(`${names[1]}, `);
  await expect(card.locator("[data-picked]")).toHaveAttribute("data-picked", names[1].replace("Order ", ""));
  await expect(card.locator("[data-figure]")).toBeHidden();
  // Escape keeps the place: the next arrow goes on from the same order.
  await page.keyboard.press("Escape");
  await expect(card.locator("[data-picked]")).toHaveCount(0);
  await expect(card.locator("[data-figure]")).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(said).toContainText(`${names[2]}, `);
});

test("a move along one order leaves the live line untouched", async ({ page }) => {
  const card = figure(page, LIVE);
  await seen(card);
  await card.getByRole("button", { name: "Stop the feed" }).click();
  await page.waitForTimeout(2000);
  const live = card.getByRole("group", { name: /held still/ });
  const box = (await live.boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width / 2, y);
  const x = await middle(card.locator("[data-picked] line"));
  await page.mouse.move(x, y);
  await page.waitForTimeout(500);
  const changes = await watchDrawing(card.locator("[data-plot] .live-window").locator(".."));
  for (const by of [1, 2, -1, -2, 0]) await page.mouse.move(x + by, y + by);
  await page.waitForTimeout(100);
  expect(await changes()).toBe(0);
});

for (const width of [390, 1440]) {
  test(`a change says which way in words and arrow, and whether that is welcome in colour, at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const card = motion(page).getByRole("figure", { name: "Four kinds of change" });
    await card.scrollIntoViewIfNeeded();
    const cases = [
      { name: "Up, welcome", words: "Up $620", arrow: "up", tone: "text-safe" },
      { name: "Up, not welcome", words: "Up 3", arrow: "up", tone: "text-critical" },
      { name: "No change", words: "No change", arrow: null, tone: "text-secondary" },
      { name: "Neither good nor bad", words: "Up 40", arrow: "up", tone: "text-secondary" },
    ];
    for (const light of [false, true]) {
      await page.evaluate((on) => document.documentElement.classList.toggle("light", on), light);
      for (const one of cases) {
        const tile = card.locator("div.flex-col", { has: page.getByText(one.name, { exact: true }) }).last();
        const chip = tile.locator("p").last().locator("span").first();
        await expect(chip).toHaveText(one.words);
        await expect(chip.locator("svg")).toHaveCount(one.arrow ? 1 : 0);
        if (one.arrow) await expect(chip.locator("svg")).toHaveClass(new RegExp(`lucide-arrow-${one.arrow}`));
        const wanted = await page.evaluate((tone) => {
          const probe = document.body.appendChild(document.createElement("span"));
          probe.className = tone;
          const color = getComputedStyle(probe).color;
          probe.remove();
          return color;
        }, one.tone);
        await expect(chip).toHaveCSS("color", wanted);
      }
    }
  });
}

test("the path stands still when nothing is being checked, and does not jump while loading", async ({ page }) => {
  const card = figure(page, "Hard case: nothing is running");
  const before = (await card.boundingBox())!.height;
  await seen(card);
  await expect(card.locator(".carry")).toHaveCount(0);
  await expect(figure(page, "Hard case: one order waits for your OK").locator('[aria-current="step"]')).toContainText("You approve");
  expect((await card.boundingBox())!.height).toBe(before);
});

test.describe("with reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  const running = (page: Page) => page.evaluate(() => document.getAnimations().filter((one) => (one.effect as KeyframeEffect).target?.closest("[data-chart]")).length);

  test("nothing animates, and a figure shows its new text at once", async ({ page }) => {
    const card = motion(page).getByRole("figure", { name: "Expected savings move" });
    await card.scrollIntoViewIfNeeded();
    expect(await running(page)).toBe(0);
    const text = await card.evaluate(
      (node) =>
        new Promise<string>((resolve) => {
          [...document.querySelectorAll("button")].find((one) => one.textContent === "Show other numbers")!.click();
          requestAnimationFrame(() => resolve(node.querySelector(".text-figure")!.textContent ?? ""));
        }),
    );
    expect(text).toBe("$9,380");
    expect(await running(page)).toBe(0);
  });

  test("the pointer's parts are at their place after one frame, and leave", async ({ page }) => {
    const card = movingLine(page);
    await card.scrollIntoViewIfNeeded();
    await points(card).focus();
    await page.keyboard.press("Home");
    await page.keyboard.press("End");
    await page.evaluate(() => new Promise(requestAnimationFrame));
    const at = await middle(card.locator(".crosshair"));
    await page.waitForTimeout(300);
    expect(await middle(card.locator(".crosshair"))).toBe(at);
    await page.keyboard.press("Escape");
    await expect(card.locator(".crosshair")).toHaveCount(0);
  });

  test("an order appears on the live line finished, with no ring, and the feed adds none", async ({ page }) => {
    const card = figure(page, LIVE);
    await card.scrollIntoViewIfNeeded();
    // No feed runs, so there is nothing to stop.
    await expect(card.getByRole("button", { name: "Stop the feed" })).toHaveCount(0);
    const line = card.locator("[data-line]");
    const before = await line.getAttribute("d");
    await page.waitForTimeout(1600);
    expect(await line.getAttribute("d")).toBe(before);
    await card.getByRole("button", { name: "One order" }).click();
    const after = await line.getAttribute("d");
    expect(after).not.toBe(before);
    await page.waitForTimeout(300);
    expect(await line.getAttribute("d")).toBe(after);
    expect(await running(page)).toBe(0);
    await expect(card.locator(".live-pulse")).toHaveCSS("opacity", "0");
  });

  test("the path's blocks rest half-way", async ({ page }) => {
    const card = figure(page, "What happens to an order that may go wrong");
    await card.scrollIntoViewIfNeeded();
    const block = card.locator(".carry:visible").first();
    await expect(block).toBeAttached();
    await expect(block).toHaveCSS("animation-name", "none");
    await expect(block).not.toHaveCSS("transform", "none");
  });

  test("the full-size button does not fade", async ({ page }) => {
    await expect(page.locator(".chart-full").first()).toHaveCSS("transition-duration", "0s");
  });
});
