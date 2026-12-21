/** Token keys for the data colours of docs/03 2.1. Nothing here is a colour value; `cssVar` turns a key into `var(--key)`. */

export type SeriesKey = "series-1" | "series-2" | "series-3" | "series-4" | "series-5" | "series-6" | "series-none";

const SLOTS: readonly SeriesKey[] = ["series-1", "series-2", "series-3", "series-4", "series-5", "series-6"];

export const cssVar = (token: string): string => `var(--${token})`;

/**
 * Class identity: safe classes wear `series-none`; the other classes take `series-1` upward in the policy's class order;
 * the seventh risky class on wears `series-none`. Depends on the class list only, never on which classes are in the data.
 */
export function classIdentity(classOrder: readonly string[], safe: readonly string[]): Record<string, SeriesKey> {
  const identity: Record<string, SeriesKey> = {};
  let slot = 0;
  for (const name of classOrder) {
    if (safe.includes(name)) {
      identity[name] = "series-none";
    } else {
      identity[name] = SLOTS[slot] ?? "series-none";
      slot += 1;
    }
  }
  return identity;
}

/** A class the policy does not list (an `other` answer, a stale label) wears `series-none`. */
export const classToken = (identity: Readonly<Record<string, SeriesKey>>, name: string): SeriesKey => identity[name] ?? "series-none";

export type RampStep = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
export type DivStep = -3 | -2 | -1 | 0 | 1 | 2 | 3;
export type Ramp = "heat" | "cool";

/**
 * A value to one of 7 steps over `[lo, hi]`. Step 0 is only for "no data" (null). A value at or below `lo` is step 1,
 * at or above `hi` step 7. An empty domain gives step 1.
 */
export function rampStep(value: number | null, domain: readonly [number, number]): RampStep {
  if (value === null || !Number.isFinite(value)) return 0;
  const [lo, hi] = domain;
  if (!(hi > lo)) return 1;
  const t = (value - lo) / (hi - lo);
  return Math.min(7, Math.max(1, 1 + Math.floor(t * 7))) as RampStep;
}

/** Three steps each side of a neutral zero, by share of the largest magnitude on the chart. Null stays null. */
export function divStep(value: number | null, maxAbs: number): DivStep | null {
  if (value === null || !Number.isFinite(value)) return null;
  if (value === 0 || !(maxAbs > 0)) return 0;
  const magnitude = Math.min(3, Math.max(1, Math.ceil((Math.abs(value) / maxAbs) * 3)));
  return (value < 0 ? -magnitude : magnitude) as DivStep;
}

export const rampToken = (ramp: Ramp, step: RampStep): string => `${ramp}-${step}`;

export function divToken(step: DivStep): string {
  if (step === 0) return "div-0";
  return step < 0 ? `div-neg-${-step}` : `div-pos-${step}`;
}

/** Ink for text on a sequential step: dark on the light steps 5 to 7. */
export const rampInk = (step: RampStep): string => (step >= 5 ? "ramp-ink-high" : "ramp-ink-low");

/** Ink for text on a diverging step: dark on the strong steps. */
export const divInk = (step: DivStep): string => (Math.abs(step) === 3 ? "ramp-ink-high" : "ramp-ink-low");

export type Tone = "neutral" | "warn" | "critical" | "safe";

/** Marker colour for a row state (status job). */
export const toneToken = (tone: Tone): string => (tone === "neutral" ? "text-muted" : `status-${tone}`);
