/** docs/03: text 4.5:1 and marks 3:1 in both themes. Reads globals.css, so a later change of a token fails here. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/** sRGB from 0 to 1, and the alpha. */
type Colour = [number, number, number, number];

const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
const block = (selector: string) => Object.fromEntries([...css.match(new RegExp(`^${selector} \\{([^}]*)\\}`, "m"))![1]!.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
const dark = block(":root");
const THEMES = { dark, light: { ...dark, ...block("\\.light") } };

const encode = (v: number) => Math.min(1, Math.max(0, v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));
const decode = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

function fromLab(L: number, a: number, b: number): [number, number, number] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [encode(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s), encode(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s), encode(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)];
}

function toLab([r, g, b]: Colour): [number, number, number] {
  const [x, y, z] = [decode(r), decode(g), decode(b)];
  const l = Math.cbrt(0.4122214708 * x + 0.5363325363 * y + 0.0514459929 * z);
  const m = Math.cbrt(0.2119034982 * x + 0.6806995451 * y + 0.1073969566 * z);
  const s = Math.cbrt(0.0883024619 * x + 0.2817188376 * y + 0.6299787005 * z);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

function colour(theme: Record<string, string>, value: string): Colour {
  const named = value.match(/^var\(--([\w-]+)\)$/);
  if (named) return colour(theme, theme[named[1]!]!);
  if (value.startsWith("#")) return [1, 3, 5].map((at) => parseInt(value.slice(at, at + 2), 16) / 255).concat(1) as Colour;
  const [L, C, H, alpha = 1] = value.match(/[\d.]+/g)!.map(Number) as [number, number, number, number?];
  return [...fromLab(L, C * Math.cos((H * Math.PI) / 180), C * Math.sin((H * Math.PI) / 180)), alpha];
}

const over = (top: Colour, under: Colour): Colour => [0, 1, 2].map((i) => top[i]! * top[3] + under[i]! * (1 - top[3])).concat(1) as Colour;
/** color-mix(in oklab), as tintOf does it. */
const mix = (a: Colour, b: Colour, share: number): Colour => {
  const [x, y] = [toLab(a), toLab(b)];
  return [...fromLab(...([0, 1, 2].map((i) => x[i]! * share + y[i]! * (1 - share)) as [number, number, number])), 1];
};
const luminance = ([r, g, b]: Colour) => 0.2126 * decode(r) + 0.7152 * decode(g) + 0.0722 * decode(b);
const ratio = (a: Colour, b: Colour) => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number];
  return (high + 0.05) / (low + 0.05);
};

const GROUNDS = ["bg-canvas", "bg-panel", "bg-elevated"];
const STATUSES = ["critical", "warn", "safe"];
const SERIES = [1, 2, 3, 4, 5, 6].map((n) => `series-${n}`);

for (const [name, theme] of Object.entries(THEMES)) {
  const of = (token: string) => colour(theme, `var(--${token})`);
  const failures: string[] = [];
  const need = (least: number, what: string, mark: Colour, ground: Colour) => {
    const got = ratio(over(mark, ground), ground);
    if (got < least) failures.push(`${what}: ${got.toFixed(2)}, needs ${least}`);
  };

  test(`${name}: text reads at 4.5 to 1`, () => {
    for (const ground of [...GROUNDS, "bg-subtle"]) {
      for (const text of ["text-primary", "text-secondary", "text-muted", "accent-text"]) need(4.5, `${text} on ${ground}`, of(text), of(ground));
    }
    for (const ground of GROUNDS) {
      const chosen = over(of("accent-soft"), of(ground));
      for (const text of ["text-primary", "text-secondary", "accent-text"]) need(4.5, `${text} on a chosen row on ${ground}`, of(text), chosen);
      // Lists with muted words stand on the page or a card; a popover's chosen row has none.
      if (ground !== "bg-elevated") need(4.5, `text-muted on a chosen row on ${ground}`, of("text-muted"), chosen);
      for (const status of STATUSES) {
        const tint = over(of(`status-${status}-bg`), of(ground));
        for (const text of [`status-${status}`, "text-primary", "text-secondary"]) need(4.5, `${text} on the ${status} tint on ${ground}`, of(text), tint);
        need(4.5, `status-${status} on ${ground}`, of(`status-${status}`), of(ground));
      }
    }
    need(4.5, "button text", of("action-contrast"), of("action"));
    need(4.5, "text on navy", of("accent-contrast"), of("accent"));
    for (const ground of ["rail", "rail-raised"]) for (const text of ["rail-text", "rail-quiet"]) need(4.5, `${text} on ${ground}`, of(text), of(ground));
    for (const step of [0, 1, 2, 3, 4, 5, 6, 7]) {
      const ink = of(step >= 5 ? "ramp-ink-high" : "ramp-ink-low");
      for (const ramp of ["heat", "cool"]) need(4.5, `figures on ${ramp}-${step}`, ink, of(`${ramp}-${step}`));
    }
    for (const step of ["neg-3", "neg-2", "neg-1", "0", "pos-1", "pos-2", "pos-3"]) need(4.5, `figures on div-${step}`, of(step.endsWith("3") ? "ramp-ink-high" : "ramp-ink-low"), of(`div-${step}`));
    // The boxes of a treemap: ordinary ink on the strongest tint of each hue.
    for (const hue of SERIES) need(4.5, `text on a ${hue} box`, of("text-primary"), mix(of(hue), of("bg-panel"), 0.3));
    // A dimmed heatmap cell: the same figures on a tint of the step.
    for (const step of [1, 2, 3, 4, 5, 6, 7]) for (const ramp of ["heat", "cool"]) need(4.5, `dimmed ${ramp}-${step}`, of("text-primary"), mix(of(`${ramp}-${step}`), of("bg-panel"), 0.3));
    assert.deepEqual(failures.splice(0), []);
  });

  test(`${name}: marks and the edges of controls show at 3 to 1`, () => {
    for (const ground of GROUNDS) {
      for (const mark of [...SERIES, "series-none", "accent", "accent-text", "border-control", "status-critical", "status-warn", "status-safe"]) need(3, `${mark} on ${ground}`, of(mark), of(ground));
    }
    assert.deepEqual(failures.splice(0), []);
  });
}
