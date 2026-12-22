import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { EDGE_MIX, edgeOf, type ColorKey } from "./charts.ts";

const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");

function tokens(selector: string): Record<string, string> {
  const start = css.indexOf(`\n${selector} {`);
  const block = css.slice(start, css.indexOf("\n}", start));
  return Object.fromEntries([...block.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]]));
}

const toLinear = (x: number) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);

/** Oklab of an opaque `#rrggbb` or `oklch(l c h)`. */
function lab(value: string): number[] {
  const oklch = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/.exec(value);
  if (oklch) {
    const [L, C, H] = oklch.slice(1).map(Number);
    return [L, C * Math.cos((H * Math.PI) / 180), C * Math.sin((H * Math.PI) / 180)];
  }
  assert.match(value, /^#[0-9a-f]{6}$/i);
  const [r, g, b] = [1, 3, 5].map((i) => toLinear(parseInt(value.slice(i, i + 2), 16) / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

function luminance([L, a, b]: number[]): number {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const clip = (x: number) => Math.min(1, Math.max(0, x));
  return 0.2126 * clip(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s) + 0.7152 * clip(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s) + 0.0722 * clip(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
}

test("the solid edge of a tinted area stands 3:1 off the card in both themes", () => {
  const dark = tokens(":root");
  const colors: ColorKey[] = ["series-1", "series-2", "series-3", "series-4", "series-5", "series-6", "series-none", "status-safe", "status-warn", "status-critical"];
  for (const theme of [dark, { ...dark, ...tokens(".light") }]) {
    const resolve = (name: string): string => theme[name].replace(/^var\(--([a-z0-9-]+)\)$/, (_, other: string) => resolve(other));
    const ink = lab(resolve("text-primary"));
    const panel = luminance(lab(resolve("bg-panel")));
    for (const color of colors) {
      assert.match(edgeOf(color), /^color-mix\(in oklab/);
      const edge = luminance(lab(resolve(color)).map((x, i) => (x * EDGE_MIX + ink[i] * (100 - EDGE_MIX)) / 100));
      const [hi, lo] = [edge, panel].sort((x, y) => y - x);
      assert.ok((hi + 0.05) / (lo + 0.05) >= 3, `${color}: ${((hi + 0.05) / (lo + 0.05)).toFixed(2)}`);
    }
  }
});
