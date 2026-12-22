import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { classIdentity, classToken, divInk, divStep, divToken, rampInk, rampStep, rampToken, toneToken, cssVar, type DivStep, type RampStep } from "./palette.ts";

test("risky classes take series slots in order, safe classes wear series-none", () => {
  const identity = classIdentity(["ok", "fraud", "chargeback", "review"], ["ok"]);
  assert.deepEqual(identity, { ok: "series-none", fraud: "series-1", chargeback: "series-2", review: "series-3" });
});

test("the seventh risky class onward wears series-none", () => {
  const names = ["a", "b", "c", "d", "e", "f", "g", "h"];
  const identity = classIdentity(names, []);
  assert.deepEqual(names.map((name) => identity[name]), ["series-1", "series-2", "series-3", "series-4", "series-5", "series-6", "series-none", "series-none"]);
});

test("loop: safe classes are always series-none, risky classes get distinct slots in list order", () => {
  for (let count = 0; count <= 9; count += 1) {
    for (let safeCount = 0; safeCount <= count; safeCount += 1) {
      const names = Array.from({ length: count }, (_, index) => `class-${index}`);
      const safe = names.slice(0, safeCount);
      const identity = classIdentity(names, safe);
      const risky = names.filter((name) => !safe.includes(name));
      for (const name of safe) assert.equal(identity[name], "series-none");
      risky.forEach((name, index) => assert.equal(identity[name], index < 6 ? `series-${index + 1}` : "series-none"));
    }
  }
  assert.equal(classToken(classIdentity(["a"], []), "unlisted"), "series-none");
});

test("sequential steps: null is 0, the domain ends are 1 and 7, the rest is stepped", () => {
  assert.equal(rampStep(null, [0, 1]), 0);
  assert.equal(rampStep(0, [0, 1]), 1);
  assert.equal(rampStep(-5, [0, 1]), 1);
  assert.equal(rampStep(1, [0, 1]), 7);
  assert.equal(rampStep(9, [0, 1]), 7);
  const cases: [number, RampStep][] = [[0.14, 1], [0.15, 2], [0.5, 4], [0.85, 6], [0.86, 7], [0.99, 7]];
  for (const [value, step] of cases) assert.equal(rampStep(value, [0, 1]), step, String(value));
  assert.equal(rampStep(3, [3, 3]), 1);
});

test("a value never reaches step 0 and steps never decrease with the value", () => {
  let last = 0;
  for (let i = 0; i <= 200; i += 1) {
    const step = rampStep(i / 200, [0, 1]);
    assert.ok(step >= 1 && step <= 7);
    assert.ok(step >= last);
    last = step;
  }
});

test("diverging steps: zero is neutral, magnitude picks one of three, sign picks the side, null stays null", () => {
  assert.equal(divStep(null, 100), null);
  assert.equal(divStep(0, 100), 0);
  const cases: [number, DivStep][] = [[1, 1], [33, 1], [34, 2], [66, 2], [67, 3], [100, 3], [250, 3], [-1, -1], [-50, -2], [-100, -3]];
  for (const [value, step] of cases) assert.equal(divStep(value, 100), step, String(value));
  assert.equal(divStep(5, 0), 0);
});

test("token keys and ink", () => {
  assert.equal(rampToken("heat", 3), "heat-3");
  assert.equal(rampToken("cool", 0), "cool-0");
  assert.equal(divToken(-3), "div-neg-3");
  assert.equal(divToken(0), "div-0");
  assert.equal(divToken(2), "div-pos-2");
  for (const step of [0, 1, 2, 3, 4] as const) assert.equal(rampInk(step), "ramp-ink-low");
  for (const step of [5, 6, 7] as const) assert.equal(rampInk(step), "ramp-ink-high");
  for (const step of [-2, -1, 0, 1, 2] as const) assert.equal(divInk(step), "ramp-ink-low");
  for (const step of [-3, 3] as const) assert.equal(divInk(step), "ramp-ink-high");
  assert.equal(cssVar("heat-3"), "var(--heat-3)");
  assert.equal(toneToken("neutral"), "text-muted");
  assert.equal(toneToken("critical"), "status-critical");
});

// Contrast of the pairs docs/03 2 states, computed from the values in globals.css.
const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");

function tokens(selector: string): Record<string, string> {
  const start = css.indexOf(`\n${selector} {`);
  const block = css.slice(start, css.indexOf("\n}", start));
  return Object.fromEntries([...block.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]]));
}

/** Linear sRGB of an opaque `oklch(l c h)`. */
function linear(value: string): number[] {
  const match = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/.exec(value);
  assert.ok(match, `not an opaque oklch colour: ${value}`);
  const [L, C, H] = match.slice(1).map(Number) as [number, number, number];
  const a = C * Math.cos((H * Math.PI) / 180);
  const b = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const clip = (x: number) => Math.min(1, Math.max(0, x));
  return [
    clip(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    clip(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    clip(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

const weigh = ([r, g, b]: number[]) => 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
const luminance = (value: string) => weigh(linear(value));

/** Luminance of an `oklch(l c h / alpha)` tint laid over an opaque ground, mixed as a browser does, in gamma space. */
function tinted(tint: string, ground: string): number {
  const [, colour, alpha] = /^(oklch\(.+) \/ ([\d.]+)\)$/.exec(tint)!;
  const gamma = (x: number) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
  const back = (x: number) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
  const under = linear(ground);
  return weigh(linear(`${colour})`).map((x, i) => back(gamma(x) * Number(alpha) + gamma(under[i]!) * (1 - Number(alpha)))));
}

test("the small words on a selected row read in both themes", () => {
  const dark = tokens(":root");
  for (const theme of [dark, { ...dark, ...tokens(".light") }]) {
    const [hi, lo] = [luminance(theme["text-secondary"]!), tinted(theme["accent-soft"]!, theme["bg-elevated"]!)].sort((x, y) => y - x) as [number, number];
    assert.ok((hi + 0.05) / (lo + 0.05) >= 4.5, `${(hi + 0.05) / (lo + 0.05)}`);
  }
});

test("every pair of the docs/03 token table holds its stated contrast, in both themes", () => {
  const dark = tokens(":root");
  const light = { ...dark, ...tokens(".light") };
  for (const [theme, of] of [["light", light], ["dark", dark]] as const) {
    const pairs: [string, string, number][] = [
      ["action-contrast", "action", 8.6],
      ["rail-text", "rail", 8.2],
      ["rail-quiet", "rail", 8.2],
      ["rail-text", "rail-raised", 8.2],
      ["accent-text", "bg-panel", 8.1],
      ["accent-text", "bg-canvas", 8.1],
      ["text-primary", "bg-canvas", 4.5],
      ["text-secondary", "bg-canvas", 4.5],
      ["text-muted", "bg-canvas", 4.5],
    ];
    if (theme === "light") pairs.push(["action-edge", "bg-panel", 3.7]);
    for (const [ink, ground, least] of pairs) {
      const [hi, lo] = [luminance(of[ink]!), luminance(of[ground]!)].sort((x, y) => y - x) as [number, number];
      const ratio = (hi + 0.05) / (lo + 0.05);
      // The table states one decimal.
      assert.ok(Math.round(ratio * 10) / 10 >= least, `${theme}: ${ink} on ${ground} is ${ratio.toFixed(2)}, under ${least}`);
    }
  }
});

// The light canvas is nearly white: a loading block or a hover shape in `subtle` must still be seen on it.
test("subtle is seen on the canvas and the panel, and words on it still read", () => {
  const dark = tokens(":root");
  const light = { ...dark, ...tokens(".light") };
  for (const [theme, of] of [["light", light], ["dark", dark]] as const) {
    for (const [ink, ground, least] of [["bg-subtle", "bg-canvas", 1.09], ["bg-subtle", "bg-panel", 1.13], ["text-muted", "bg-subtle", 4.5], ["accent-text", "bg-subtle", 4.5]] as const) {
      const [hi, lo] = [luminance(of[ink]!), luminance(of[ground]!)].sort((x, y) => y - x) as [number, number];
      assert.ok((hi + 0.05) / (lo + 0.05) >= least, `${theme}: ${ink} on ${ground} is ${((hi + 0.05) / (lo + 0.05)).toFixed(3)}, under ${least}`);
    }
  }
});
