import type { Format } from "./charts.ts";

const DASH = "—";
const MINUS = "−";

const group = (value: number, digits: number) =>
  Math.abs(value).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });

const sign = (value: number) => (value < 0 ? MINUS : "");

export function usd(value: number, digits = 0): string {
  if (!Number.isFinite(value)) return DASH;
  return `${sign(value)}$${group(value, digits)}`;
}

/** Signed dollars for deltas: `+$4,120`, `−$195`, and a bare `$0` for zero. */
export function usdDelta(value: number, digits = 0): string {
  if (!Number.isFinite(value)) return DASH;
  const shown = group(value, digits);
  if (Number(shown.replace(/,/g, "")) === 0) return "$0";
  return `${value < 0 ? MINUS : "+"}$${shown}`;
}

/** Takes a fraction (0.78), returns `78%`. */
export function pct(fraction: number, digits = 0): string {
  if (!Number.isFinite(fraction)) return DASH;
  return `${(fraction * 100).toFixed(digits)}%`;
}

/** A share in whole numbers: "3%", "under 1%". */
const share = (fraction: number) => (fraction >= 0.0005 && fraction < 0.01 ? "under 1%" : pct(fraction));

/** Two decimals under 1 ms (zero stays 0.0), one decimal under 10 ms, whole milliseconds above, thousands grouped. */
export function ms(value: number): string {
  if (!Number.isFinite(value)) return DASH;
  const digits = Math.abs(value) < 1 && value !== 0 ? 2 : Math.abs(value) < 10 ? 1 : 0;
  return `${group(value, digits)} ms`;
}

/** Three significant digits, thousands abbreviated: `21.1`, `124`, `1.23M`. For figures in narrow table cells. */
export function compact(value: number): string {
  if (!Number.isFinite(value)) return DASH;
  return `${sign(value)}${Math.abs(value).toLocaleString("en-US", { notation: "compact", maximumSignificantDigits: 3 })}`;
}

export function integer(value: number): string {
  if (!Number.isFinite(value)) return DASH;
  return `${sign(value)}${group(value, 0)}`;
}

/** A tile is narrow on a phone, so money from a million is short there: `$12.3M`. The tile writes every figure under it. */
export function tileFigure(format: Format, value: number | null): string {
  const isMoney = format === "usd" || format === "usd_change";
  if (!isMoney || value === null || !Number.isFinite(value) || Math.abs(value) < 1_000_000) return formatAs(format, value);
  return `${format === "usd_change" && value > 0 ? "+" : ""}${sign(value)}$${compact(Math.abs(value))}`;
}

/** Long ids (UUIDs, hashes) shortened to head…tail; short ids pass through. */
export function compactId(id: string, head = 6, tail = 3): string {
  return id.length <= head + tail + 1 ? id : `${id.slice(0, head)}…${id.slice(-tail)}`;
}

/** `meta-llama/Llama-3.3-70B-Instruct` becomes `Llama-3.3-70B-Instruct`. */
export function modelShort(id: string): string {
  return id.slice(id.lastIndexOf("/") + 1);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const two = (value: number) => String(value).padStart(2, "0");

/** Milliseconds since 1970. The API sometimes sends a time without its zone, which is UTC. */
export const utcMs = (iso: string): number => Date.parse(/(Z|[+-]\d\d:?\d\d)$/i.test(iso) ? iso : `${iso}Z`);

/** `21 Dec 2026, 18:40 UTC`. The API sends UTC, sometimes without a zone suffix, so a bare time is read as UTC rather than local. */
export function utcStamp(iso: string): string {
  const date = new Date(utcMs(iso));
  if (Number.isNaN(date.getTime())) return DASH;
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}, ${two(date.getUTCHours())}:${two(date.getUTCMinutes())} UTC`;
}

/** A figure the way its `Format` says to write it. `percent` takes a fraction, like `pct`. */
export function formatAs(format: Format, value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "not measured";
  const cents = value !== 0 && Math.abs(value) < 10 && !Number.isInteger(value) ? 2 : 0;
  switch (format) {
    case "usd":
      return usd(value, cents);
    case "usd_change":
      return usdDelta(value, cents);
    case "count":
    case "score":
      return integer(Math.round(value));
    case "percent":
      return share(value);
    case "chance":
      return `${Math.round(value * 100)} in 100`;
    case "ms":
      // Float dust from a difference is nothing, not a very short time.
      if (Math.abs(value) < 1e-9) return "0 ms";
      if (value > 0 && value < 0.1) return "under 0.1\u00a0ms";
      return ms(value);
    case "decimal":
      return `${sign(value)}${Math.abs(value).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
    case "hours":
      return `${sign(value)}${Math.abs(value).toLocaleString("en-US", { maximumFractionDigits: 1 })} h`;
  }
}

/**
 * The texts of one value axis. Every tick gets the decimals the step needs, so round, evenly spaced ticks are never
 * printed unevenly or twice. `ticks` rise in equal steps. A chance is a bare number: the axis name says "in 100".
 */
export function formatTicks(format: Format, ticks: readonly number[]): string[] {
  const times = format === "percent" || format === "chance" ? 100 : 1;
  const step = Math.abs((ticks[1] ?? 0) - (ticks[0] ?? 0)) * times;
  const money = format === "usd" || format === "usd_change";
  let digits = 0;
  while (digits < 12 && Math.abs(step * 10 ** digits - Math.round(step * 10 ** digits)) > 1e-6 * step * 10 ** digits) digits += 1;
  if (money && digits === 1) digits = 2;
  const unit = format === "percent" ? "%" : format === "ms" ? " ms" : format === "hours" ? " h" : "";
  return ticks.map((tick) => {
    const plus = format === "usd_change" && tick > 0 ? "+" : "";
    return `${sign(tick)}${plus}${money ? "$" : ""}${group(tick * times, digits)}${unit}`;
  });
}
