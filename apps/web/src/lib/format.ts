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

/** `21 Dec 2026, 18:40 UTC`. The API sends UTC, sometimes without a zone suffix, so a bare time is read as UTC rather than local. */
export function utcStamp(iso: string): string {
  const date = new Date(/(Z|[+-]\d\d:?\d\d)$/i.test(iso) ? iso : `${iso}Z`);
  if (Number.isNaN(date.getTime())) return DASH;
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}, ${two(date.getUTCHours())}:${two(date.getUTCMinutes())} UTC`;
}
