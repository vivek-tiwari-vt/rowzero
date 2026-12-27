/** The figures of the clean data: the groups of the map, and what an example of a finding shows; and what a field offers. */
import type { DataVersion } from "../api/types.ts";
import type { LegendItem } from "../charts.ts";
import { problemOf, valueText, type IndustryWords } from "../labels/index.ts";
import { classIdentity, classToken, type SeriesKey } from "../palette.ts";

/** A small or uneven gain can fail the checks even when the average score goes up. */
export function madeUpDecision(used: unknown): string {
  if (used === true) return "The chosen model learned from the extra rows.";
  if (used === false) return "The chosen model left the extra rows out.";
  return "The checks will decide whether to use the extra rows.";
}

/** Below five extra rows the server returns a placeholder of 0.5 instead of running five checks. */
export function toldApart(rows: number, score: number | null): string {
  if (rows < 5 || score === null) return "How easily a model could tell the rows apart was not measured.";
  return `A model trying to tell them apart from real rows scored ${Math.round(score <= 1 ? score * 100 : score)} out of 100. A guess scores 50.`;
}

export interface MapGroups {
  /** The map is of a learned column: its groups are that column's values, not the business's problems. */
  isValue: boolean;
  keys: readonly string[];
  nameOf: (key: string) => string;
  colorOf: (key: string) => SeriesKey;
  /** One entry for each colour, so no group carries two names. */
  legend: LegendItem[];
}

export function mapGroups(points: readonly { problem: string }[], words: IndustryWords, classes: readonly string[], safe: readonly string[], column: string | null = null): MapGroups {
  // A made-up row of an amount has no problem: "" is not a value of anything.
  const isValue = points.some((point) => point.problem !== "" && !classes.includes(point.problem));
  const keys = isValue ? [...new Set(points.flatMap((point) => point.problem || []))] : classes;
  // Without its column a value can only be printed as stored.
  const nameOf = (key: string) => (!isValue ? problemOf(words, key).name : column ? valueText(words, column, key) : key);
  const identity = classIdentity(keys, isValue ? [] : safe);
  const colorOf = (key: string) => classToken(identity, key);
  const legend = [...new Set(keys.map(colorOf))].map((color) => {
    const own = keys.filter((key) => colorOf(key) === color);
    const one = isValue ? nameOf(own[0]) : problemOf(words, own[0]).short;
    const label = own.length === 1 ? one : !isValue && own.every((key) => safe.includes(key)) ? "No problem" : "Others";
    return { label, color };
  });
  return { isValue, keys, nameOf, colorOf, legend };
}

/** "5 to 5586.62" is a range of a number column, cut where a machine cut it: from ten on it is said in whole numbers. */
export function binText(words: IndustryWords, column: string, label: string): string {
  const ends = /^(-?[\d.]+(?:e[+-]?\d+)?) to (-?[\d.]+(?:e[+-]?\d+)?)$/.exec(label)?.slice(1).map(Number);
  if (!ends) return label ? valueText(words, column, label) : "Not recorded";
  const [low, high] = ends.map((end) => valueText(words, column, Math.abs(end) >= 10 ? Math.round(end) : Math.round(end * 10) / 10));
  return low === high ? low : `${low} to ${high}`;
}

/**
 * What a "Try it" field offers, by the text of each option. A true or false column is listed as "True" and "False",
 * which no model has seen: rows hold real booleans.
 */
export function choicesOf(values: readonly unknown[], own: unknown): Map<string, unknown> {
  const isFlag = typeof own === "boolean" || (own === null && values.length > 0 && values.every((value) => /^(true|false)$/i.test(String(value))));
  return new Map([...(isFlag ? [true, false] : values), own].map((value) => [String(value), value]));
}

const SHOWN = 6;

/** The values of an example row, the one the finding points at first, and how many more there are. */
export function exampleValues(example: DataVersion["findings"][number]["examples"][number]): { shown: [string, unknown][]; more: number } {
  const all = Object.entries(example.row);
  const sorted = [...all.filter(([name]) => name === example.column), ...all.filter(([name]) => name !== example.column)];
  return { shown: sorted.slice(0, SHOWN), more: Math.max(0, all.length - SHOWN) };
}
