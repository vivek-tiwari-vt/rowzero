import type { VerifiedMetric } from "../api/types.ts";

/** The server's rule for what counts as a number written in a text (`NUMBER` in forensics_agent.py). */
const NUMBER = /(?<![\p{L}\p{N}_.:/-])[-+]?\$?\d[\d,]*(?:\.\d+)?%?(?![\p{L}\p{N}_:/-]|\.\d)/gu;

export interface Cited {
  token: string;
  at: number;
  value: number;
  decimals: number;
  isPercent: boolean;
}

export function citedNumbers(text: string): Cited[] {
  return [...text.matchAll(NUMBER)].map((match) => {
    const digits = match[0].replace(/^[-+$%]+|[-+$%]+$/g, "").replace(/,/g, "");
    return {
      // A comma that ends a clause is not part of the number.
      token: match[0].replace(/,+$/, ""),
      at: match.index,
      value: Number(digits),
      decimals: digits.split(".")[1]?.length ?? 0,
      isPercent: match[0].endsWith("%"),
    };
  });
}

/** Every number among the values, also those inside texts, lists and objects. Signs are left off, as the server does. */
export function numbersIn(values: unknown): number[] {
  if (typeof values === "number") return Number.isFinite(values) ? [Math.abs(values)] : [];
  if (typeof values === "string") return citedNumbers(values).map((cited) => cited.value);
  if (typeof values !== "object" || values === null) return [];
  return Object.values(values).flatMap(numbersIn);
}

/** True when a known number rounds to the written one; a percentage may be a share between 0 and 1. */
export function isGrounded({ value, decimals, isPercent }: Cited, known: readonly number[]): boolean {
  const tolerance = 0.5 * 10 ** -decimals + 1e-9;
  return known.some((number) => {
    // Stricter than the server: a share is not a whole number, so 0.72 is never "1" or "1%".
    const isShare = decimals === 0 && number > 0 && number < 1;
    const scales = isPercent ? (isShare ? [100] : [1, 100]) : isShare ? [] : [1];
    return scales.some((scale) => Math.abs(number * scale - value) <= tolerance);
  });
}

const EXACT = 1e-9;
const isMoney = ({ token }: Cited) => token.includes("$");

/** A dollar amount never comes from a percentage, nor the other way round. */
const clash = (cited: Cited, said: Cited) => (isMoney(cited) && said.isPercent) || (cited.isPercent && isMoney(said));

/**
 * How well a query's named result fits a written number, lower is better: 0 as written, 0.5 a percentage and its
 * fraction, 1 money and a plain figure, from 3 only rounded.
 */
function closeness(cited: Cited, said: Cited): number {
  if (clash(cited, said)) return Infinity;
  const known = said.isPercent && !cited.isPercent ? said.value / 100 : said.value;
  const isShare = cited.isPercent && !said.isPercent && said.value <= 1;
  const off = Math.abs((isShare ? known * 100 : known) - cited.value);
  const sameKind = cited.isPercent === said.isPercent && isMoney(cited) === isMoney(said);
  // A plain count above 1 is not a percentage, even when the digits agree.
  if (off < EXACT && !(cited.isPercent && !said.isPercent && !isShare)) return sameKind ? 0 : cited.isPercent !== said.isPercent ? 0.5 : 1;
  return isGrounded(cited, [known]) ? 3 + Math.min(off, 0.9) : Infinity;
}

/**
 * Which query a number comes from, or null. First a named result that says it exactly; then, if it is one of the
 * order's `own` values, none; then a named result that rounds to it; then a row, exact before rounded.
 */
function sourceOf(cited: Cited, metrics: readonly VerifiedMetric[], own: readonly number[]): number | null {
  const ranks = metrics.map((metric) => Math.min(...citedNumbers(metric.formatted_value).map((said) => closeness(cited, said))));
  const best = Math.min(...ranks);
  if (best < 1) return ranks.indexOf(best);
  if (isGrounded(cited, own)) return null;
  if (best < Infinity) return ranks.indexOf(best);
  const rows = metrics.map((metric) => (citedNumbers(metric.formatted_value).some((said) => clash(cited, said)) ? [] : numbersIn(metric.rows)));
  const same = (number: number) => Math.abs(number - cited.value) < EXACT || (cited.isPercent && Math.abs(number * 100 - cited.value) < EXACT);
  const exact = rows.findIndex((known) => known.some(same));
  const found = exact >= 0 ? exact : rows.findIndex((known) => isGrounded(cited, known));
  return found >= 0 ? found : null;
}

export interface Piece {
  text: string;
  /** Where it stands in the whole text. */
  at: number;
  /** Which checked number it comes from; null for words and for numbers no query gave. */
  source: number | null;
}

/** A text cut so each number that a query gave stands alone. */
export function pieces(text: string, metrics: readonly VerifiedMetric[], own: readonly number[] = []): Piece[] {
  const out: Piece[] = [];
  let done = 0;
  const push = (end: number, source: number | null) => {
    if (end > done) out.push({ text: text.slice(done, end), at: done, source });
    done = end;
  };
  for (const cited of citedNumbers(text)) {
    const source = sourceOf(cited, metrics, own);
    if (source === null) continue;
    push(cited.at, null);
    push(cited.at + cited.token.length, source);
  }
  push(text.length, null);
  return out;
}

/** True when this value of a row is, or rounds to, the written number. */
export function holds(number: string, cell: unknown): boolean {
  const [cited] = citedNumbers(number);
  return cited !== undefined && isGrounded(cited, numbersIn(cell));
}

/** A query's rows with those that hold the number first, so it is among the few shown. */
export function holdingFirst(rows: readonly unknown[][], number: string): unknown[][] {
  return [...rows].sort((a, b) => Number(holds(number, b)) - Number(holds(number, a)));
}
