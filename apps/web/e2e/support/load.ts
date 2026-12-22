import axe from "axe-core";
import { expect, type Browser, type BrowserContextOptions } from "@playwright/test";
import { watchSettling } from "./app";
import { auditWhole } from "./finish";
import { measureDensity, misnamedNow, movingNow, sidewaysNow, unfocusedNow } from "./measure";
import type { Walked } from "./pages";
import { THEMES, type Load, type Theme } from "./walked";

export const SIZES = [
  { width: 1440, height: 900, isPhone: false },
  { width: 390, height: 844, isPhone: true },
] as const;
/** Enough presses to leave the menu and top bar and walk a long page. */
const MOST_TABS = 150;
const firstLine = (error: unknown) => (error instanceof Error ? error.message : String(error)).split("\n")[0]!.slice(0, 300);

/** One load of one page, measured. It never throws for a fault of the page: that goes into `broken`, so the rest is still judged. */
export async function measureLoad(
  browser: Browser,
  baseURL: string,
  walked: Walked,
  theme: Theme,
  size: (typeof SIZES)[number],
  storageState?: BrowserContextOptions["storageState"],
): Promise<Load> {
  const context = await browser.newContext({
    baseURL,
    storageState,
    viewport: { width: size.width, height: size.height },
    hasTouch: size.isPhone,
    isMobile: size.isPhone,
    colorScheme: theme,
    reducedMotion: "reduce",
  });
  const found: Load = { theme, width: size.width, finish: [], shift: 0, errors: [], failed: [], foreign: [] };
  try {
    context.setDefaultNavigationTimeout(30_000);
    await context.addInitScript((chosen) => {
      localStorage.setItem("rowzero-theme", chosen);
      const counter = window as unknown as { __shift: number };
      counter.__shift = 0;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) if (!entry.hadRecentInput) counter.__shift += entry.value;
      }).observe({ type: "layout-shift", buffered: true });
    }, theme);
    const page = await context.newPage();
    const own = new URL(baseURL).origin;
    // The page that is meant to be missing answers 404 itself, and the browser logs that.
    const isMeant = (url: string) => walked.status !== undefined && url === `${own}${walked.path}`;
    page.on("console", (message) => {
      if (message.type() === "error" && !isMeant(message.location().url)) found.errors.push(message.text().slice(0, 300));
    });
    page.on("pageerror", (error) => found.errors.push(`crash: ${error.message.slice(0, 300)}`));
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.protocol.startsWith("http") && url.origin !== own) found.foreign.push(url.href);
    });
    page.on("response", (response) => {
      if (response.status() >= 400 && !isMeant(response.url())) found.failed.push(`${response.status()} ${response.url()}`);
    });
    // A stream or a prefetch cut off by the browser itself is not a failure.
    page.on("requestfailed", (request) => {
      const why = request.failure()?.errorText ?? "";
      if (why !== "net::ERR_ABORTED") found.failed.push(`${why} ${request.url()}`);
    });
    const settled = watchSettling(page);
    // A page that never settled once is measured as it is, rather than waited for again at every width.
    const settle = async () => {
      if (found.broken) return;
      await settled().catch((error: unknown) => {
        found.broken = firstLine(error);
      });
    };
    const response = await page.goto(walked.path);
    const wanted = walked.status ?? 200;
    if (response?.status() !== wanted) found.broken = `answered ${response?.status()}, not ${wanted}`;
    await settle();
    found.shift = await page.evaluate(() => (window as unknown as { __shift: number }).__shift);
    if (!size.isPhone) {
      found.h1 = await page.locator("h1").count();
      found.density = await page.evaluate(measureDensity);
      found.moving = await page.evaluate(movingNow);
      await page.evaluate(axe.source);
      found.axe = await page.evaluate(async () => {
        const run = (window as unknown as { axe: typeof import("axe-core") }).axe;
        // It runs the words of a control together, "Stolen card$2,321", and misses them in the name; misnamedNow compares each piece.
        const { violations } = await run.run(document, { rules: { "label-content-name-mismatch": { enabled: false } } });
        return violations
          .filter((one) => one.impact === "serious" || one.impact === "critical")
          .map((one) => `${one.id}: ${one.help} at ${one.nodes.slice(0, 3).map((node) => node.target.join(" ")).join(", ")}`);
      });
      found.axe.push(...(await page.evaluate(misnamedNow)));
    }
    // Before the Tab presses, which scroll the page and open tooltips; after everything that counts one screen.
    found.finish = await auditWhole(page, settle);
    if (!size.isPhone && theme === "light") {
      const inApp = walked.path.startsWith("/app");
      const unfocused = new Set<string>();
      let wasInPage = false;
      for (let at = 0; at < MOST_TABS; at++) {
        await page.keyboard.press("Tab");
        const [isInPage, isOut] = await page.evaluate(() => [!!document.activeElement?.closest("main"), document.activeElement === document.body]);
        // Round once: back at the start, or on an app page past the last control of the page.
        if (isOut || (inApp && wasInPage && !isInPage)) break;
        wasInPage ||= isInPage;
        const bare = await page.evaluate(unfocusedNow);
        if (bare) unfocused.add(bare);
      }
      found.unfocused = [...unfocused];
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      found.sideways = [];
      for (const width of [375, 768, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await settle();
        found.sideways.push(...(await page.evaluate(sidewaysNow)));
      }
    }
  } catch (error) {
    found.broken ??= firstLine(error);
  } finally {
    await context.close();
  }
  return found;
}

/** Everything one load can be faulted for, apart from how full the page is. */
function faultsOf(load: Load): string[] {
  const found = [
    ...(load.broken ? [`broken: ${load.broken}`] : []),
    ...(load.h1 === undefined || load.h1 === 1 ? [] : [`${load.h1} h1`]),
    ...(load.density && load.density.amber > 1 ? [`${load.density.amber} amber buttons`] : []),
    ...(load.shift < 0.02 ? [] : [`layout shift ${load.shift}`]),
    ...load.errors, ...load.failed, ...load.foreign,
    ...(load.sideways ?? []), ...(load.unfocused ?? []), ...(load.moving ?? []), ...(load.axe ?? []),
    ...load.finish.map((one) => `${one.rule} | ${one.where} | ${one.detail}`),
  ];
  return found.map((line) => `${load.theme} ${load.width}: ${line}`);
}

/**
 * For a page only a journey can make, or only a signed-in visitor can see: the walk's four loads of it, as whoever
 * `storageState` is. A soft assertion, so the journey goes on.
 */
export async function expectClean(browser: Browser, baseURL: string, address: string, storageState?: BrowserContextOptions["storageState"]) {
  const url = new URL(address, baseURL);
  const walked = { path: url.pathname + url.search };
  const found: string[] = [];
  for (const size of SIZES) for (const theme of THEMES) found.push(...faultsOf(await measureLoad(browser, baseURL, walked, theme, size, storageState)));
  expect.soft(found, walked.path).toEqual([]);
}
