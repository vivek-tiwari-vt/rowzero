import { formatAs } from "../format.ts";
import type { ColumnWords, FixWords, IndustryWords, Noun, Unit } from "./index.ts";

const MINUS = "−";
/** Keeps a figure and its unit on one line. */
const NBSP = "\u00a0";
/** What the API writes in place of personal data. */
const MASK = /<(?:email|phone|ssn|card):[0-9a-f]+>/g;
const ONLY_MASK = /^<(?:email|phone|ssn|card):[0-9a-f]+>$/;

const blank = (value: unknown): boolean =>
  value === null || value === undefined || (typeof value === "string" && value.trim() === "") || (typeof value === "number" && !Number.isFinite(value));

export const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
export const spaced = (stored: string): string => stored.replace(/_+/g, " ").trim();

/** Ending, unit, what the heading keeps of it, what the sentence says after the value. */
const ENDINGS: [RegExp, Unit | null, string, string?][] = [
  [/_usd$/, "usd", ""],
  [/_km$/, "km", ""],
  [/_mins$/, "min", ""],
  [/_hours$/, "hour", ""],
  [/_days$/, "day", ""],
  [/_pct$/, "%", ""],
  [/_24h$/, null, ", last 24 hours", "in the last 24 hours"],
  [/_1h$/, null, ", last hour", "in the last hour"],
];

/** A stored column name as words, the unit its ending says it is in, and how it reads in a sentence. */
export function fromName(column: string): { name: string; unit?: Unit; sentence: string } {
  const found = ENDINGS.find(([ending]) => ending.test(column));
  const [ending, unit, tail, after] = found ?? [/$/, null, "", ""];
  const stem = capital(spaced(column.replace(ending, "")) || spaced(column));
  const lower = stem.toLowerCase();
  return {
    name: stem + tail,
    // Years, postcodes and ids are names that happen to be digits.
    unit: unit ?? (/(^|_)(year|zip|postcode|id)$/i.test(column) ? "id" : undefined),
    sentence: after ? `${lower}: {} ${after}` : `${lower} {}`,
  };
}

function measure(value: number, unit: Unit | undefined): string {
  const size = Math.abs(value);
  const shown = size.toLocaleString("en-US", size > 0 && size < 0.01 ? { maximumSignificantDigits: 2 } : { maximumFractionDigits: 2 });
  const text = (value < 0 && shown !== "0" ? MINUS : "") + shown;
  if (!unit) return text;
  if (unit === "%" || unit === "share") return `${text}%`;
  const plural = (unit === "hour" || unit === "day" || unit === "cycle") && shown !== "1" ? "s" : "";
  return `${text}${NBSP}${unit}${plural}`;
}

/** Nobody reads 25,878 minutes: from two hours say hours, from two days say days. */
function duration(minutes: number): string {
  if (Math.abs(minutes) >= 2880) {
    const days = minutes / 1440;
    // A short stretch keeps a decimal: 60 hours is 2.5 days, not 3.
    return measure(Math.abs(days) < 10 ? Math.round(days * 10) / 10 : Math.round(days), "day");
  }
  if (Math.abs(minutes) >= 120) return measure(Math.round(minutes / 6) / 10, "hour");
  return measure(minutes, "min");
}

function number(value: number, unit: Unit | undefined): string {
  if (unit === "id") return String(value);
  if (unit === "usd") {
    const money = formatAs("usd", value);
    return /[1-9]/.test(money) ? money : "$0";
  }
  if (unit === "min") return duration(value);
  if (unit === "hour") return duration(Math.abs(value * 60) >= 1 ? Math.round(value * 60) : value * 60);
  return measure(unit === "share" ? value * 100 : value, unit);
}

export function format(value: unknown, unit: Unit | undefined, words: Record<string, string> | undefined): string {
  if (blank(value)) return "Not recorded";
  const stored = String(value);
  if (words && Object.hasOwn(words, stored)) return words[stored]!;
  if (typeof value === "number") return number(value, unit);
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (ONLY_MASK.test(stored)) return "Hidden";
  // A CSV upload sends figures as text.
  if (unit && unit !== "id" && Number.isFinite(Number(stored))) return number(Number(stored), unit);
  if (unit === "id") return stored;
  // Only code-like text is rewritten; notes and addresses stay as written.
  if (/^[a-z0-9_]+$/.test(stored)) return capital(spaced(stored));
  if (/^\w*_\w*$/.test(stored)) return capital(spaced(stored).replace(/\b[A-Za-z]+\b/g, (word) => word.toLowerCase()));
  return stored.replace(MASK, "hidden");
}

/**
 * How a value reads inside a sentence, with `{}` standing for the value:
 * one template, [for exactly 1, otherwise], a sentence per stored value, or by sign ("+", "-", "0", size without the sign).
 */
export type Sentence = string | readonly [string, string] | Readonly<Record<string, string>>;

export function column(
  name: string,
  order: number,
  sentence: Sentence,
  unit: Unit | undefined,
  words?: Record<string, string>,
): ColumnWords {
  const reading = (value: unknown): string => {
    const lower = name.charAt(0).toLowerCase() + name.slice(1);
    if (blank(value)) return `${lower} not recorded`;
    if (ONLY_MASK.test(String(value))) return `${lower} hidden`;
    let template: string | undefined;
    let shown = value;
    if (typeof sentence === "string") template = sentence;
    else if (Array.isArray(sentence)) template = sentence[format(value, unit, words) === "1" ? 0 : 1];
    else {
      const bySentence = sentence as Record<string, string>;
      const stored = String(value);
      if (Object.hasOwn(bySentence, stored)) template = bySentence[stored];
      else if ("+" in bySentence && Number.isFinite(Number(value))) {
        const sign = Number(value) > 0 ? "+" : Number(value) < 0 ? "-" : "0";
        template = bySentence[sign];
        // The sentence says "up" or "down" itself; without one the value keeps its minus.
        if (template !== undefined) shown = Math.abs(Number(value));
      }
    }
    const text = format(shown, unit, words);
    return template === undefined ? `${lower}: ${text}` : template.replace("{}", () => text);
  };
  return { name, order, unit, reading };
}

interface Raw {
  business: string;
  noun: Noun;
  idPrefix: string;
  goesWell: string;
  /** key: name, short, sentence, and true when nothing is wrong */
  problems: Record<string, readonly [string, string, string, true?]>;
  /** key: name, sentence, unit when the ending of the stored name does not say it. Listed most telling first. */
  columns: Record<string, readonly [string, Sentence, Unit?]>;
  values: Record<string, Record<string, string>>;
  /** column, then stored value: the button, while it runs, once done */
  fixes: Record<string, Record<string, readonly [string, string, string]>>;
}

const each = <T, U>(record: Record<string, T>, make: (value: T, key: string, position: number) => U): Record<string, U> =>
  Object.fromEntries(Object.entries(record).map(([key, value], position) => [key, make(value, key, position)]));

export function industry(raw: Raw): IndustryWords {
  const problems = each(raw.problems, ([name, short, plain, safe]) => ({ name, short, plain, safe: safe === true }));
  // The known answer reads as the problem's name, not as its stored key.
  const values: Record<string, Record<string, string>> = { ...raw.values, ground_truth_label: each(problems, (problem) => problem.name) };
  return {
    business: raw.business,
    noun: raw.noun,
    idPrefix: raw.idPrefix,
    goesWell: raw.goesWell,
    problems,
    columns: each(raw.columns, ([name, sentence, unit], key, position) =>
      column(name, position, sentence, unit ?? fromName(key).unit, values[key]),
    ),
    values,
    fixes: each(raw.fixes, (options) => each(options, ([name, doing, done]): FixWords => ({ name, doing, done }))),
  };
}
