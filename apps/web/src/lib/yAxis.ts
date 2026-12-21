export type Edge = number | "auto";

export interface YScale {
  domain: [number, number];
  /** Evenly spaced round values from the domain's low edge to its high edge. */
  ticks: number[];
}

const STEPS = [1, 2, 2.5, 5, 10] as const;

/** The smallest of 1, 2, 2.5, 5 times a power of ten that is at least `raw`. */
function roundStep(raw: number): number {
  const power = 10 ** Math.floor(Math.log10(raw));
  return (STEPS.find((step) => step * power >= raw * (1 - 1e-9)) ?? 10) * power;
}

const clean = (value: number) => Number(value.toPrecision(12));

/**
 * The y scale of a chart whose data spans `lo` to `hi`. A numeric edge stays where it is; an "auto" edge grows to the next
 * round value. Ticks are `count` or fewer evenly spaced round values, so no tick sits at 0.35 beside one at 1.00.
 */
export function yScale(lo: number, hi: number, edges: readonly [Edge, Edge], count = 4): YScale {
  const low = edges[0] === "auto" ? lo : edges[0];
  const high = edges[1] === "auto" ? hi : edges[1];
  const span = high > low ? high - low : Math.max(1, Math.abs(high));
  const step = roundStep(span / count);
  const bottom = edges[0] === "auto" ? Math.floor(low / step + 1e-9) * step : low;
  const flat = !(high > low);
  const top = edges[1] === "auto" ? Math.max(Math.ceil(high / step - 1e-9) * step, bottom + (flat ? step * count : step)) : Math.max(high, bottom + step);
  const ticks: number[] = [];
  for (let at = Math.ceil(bottom / step - 1e-9); at * step <= top + step * 1e-9; at += 1) ticks.push(clean(at * step));
  return { domain: [clean(bottom), clean(top)], ticks };
}
