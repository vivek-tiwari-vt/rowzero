import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { STATE_WORDS } from "./apps/apps.ts";
import { outcomeText, wordsFor } from "./labels/index.ts";
import { ROLE_NAMES } from "./roles.ts";
import { CHARTS, INDUSTRY_SLUGS, SITE_PAGES, TERMS } from "./site.ts";

test("every public page exists and has its own title", () => {
  for (const { path } of SITE_PAGES) {
    const file = new URL(`../app/(site)${path === "/" ? "" : path}/page.tsx`, import.meta.url);
    assert.ok(existsSync(file), path);
    assert.match(readFileSync(file, "utf8"), /export const metadata: Metadata = siteMetadata\(/, path);
  }
  assert.equal(new Set(SITE_PAGES.map((page) => page.description)).size, SITE_PAGES.length);
});

test("every industry page has its own words", () => {
  for (const slug of INDUSTRY_SLUGS) assert.notEqual(wordsFor(slug).noun.one, "row", slug);
});

test("every chart of the kit is explained on the help page", () => {
  // Parts of charts, not charts a page shows.
  const parts = ["ChartCard", "ChartTable", "ExplainSwitch", "Explanation", "FigureChange", "GraphBox", "Legend", "LiveSurface", "Mark", "MomentPins", "MorphPath", "Plot", "Silhouette", "StretchReading", "Swatch", "Tooltip", "TrendChart", "TrendLegend", "TrendPointer", "TrendSurface"];
  const files = readdirSync(new URL("../components/charts", import.meta.url)).filter((name) => name.endsWith(".tsx")).map((name) => name.slice(0, -4));
  assert.deepEqual(files.filter((name) => !parts.includes(name)).sort(), Object.keys(CHARTS).sort());
});

test("every word the app shows for an outcome, an app or a role has one meaning", () => {
  const terms = TERMS.map(([term]) => term);
  const outcomes = ["no_action", "no_viable_action", "shadow_logged", "awaiting_approval", "auto_executed", "approved", "declined"] as const;
  for (const word of [...outcomes.map((status) => outcomeText(wordsFor("fintech_checkout"), status).word), ...Object.values(STATE_WORDS), ...Object.values(ROLE_NAMES), "Practice order book"]) assert.ok(terms.includes(word), word);
  assert.equal(new Set(terms).size, terms.length);
});
