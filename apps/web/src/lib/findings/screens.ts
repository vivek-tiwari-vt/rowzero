/** The words and headlines of a written screen, all worked out from its rows. */
import { formatAs, usd } from "../format.ts";
import type { Datum, Format, TableData } from "../charts.ts";
import { fixOf, outcomeText, problemOf, rowName, valueText, type IndustryWords } from "../labels/index.ts";
import { STEP_WORDS } from "../orders/waiting.ts";
import type { Row } from "../screens/rows.ts";
import type { Status } from "./results.ts";

const FORMATS: Record<string, Format> = { orders: "count", at_stake_usd: "usd", worth_usd: "usd", cost_usd: "usd", certainty: "percent", check_ms: "ms" };
export const formatOf = (measure: unknown): Format => FORMATS[String(measure)] ?? "count";

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
export const text = (value: unknown): string => (typeof value === "string" ? value : "");
export const num = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);
export const figureOf = (measure: unknown, value: unknown): string => formatAs(formatOf(measure), num(value));

export function measureName(words: IndustryWords, measure: unknown): string {
  const names: Record<string, string> = {
    orders: `Number of ${words.noun.many}`,
    at_stake_usd: "At stake",
    worth_usd: "Worth",
    cost_usd: "Cost",
    certainty: "Certainty",
    check_ms: "Check time",
  };
  return names[String(measure)] ?? capital(String(measure));
}

export const statusName = (words: IndustryWords, status: string): string => outcomeText(words, status as Status)?.word ?? capital(status);

/** A breakdown by problem leaves out what has nothing wrong: "fine" is no problem. */
export const withoutFine = (rows: readonly Row[]): readonly Row[] => rows.filter((row) => !(row.by === "problem" && row.group === "fine"));
/** The same for rows that are orders. */
export const mayGoWrongOnly = (rows: readonly Row[]): readonly Row[] => rows.filter((row) => row.problem !== "fine");

export const overOrders = (row: Row, words: IndustryWords): string | undefined => {
  const orders = num(row.orders);
  return orders === null ? undefined : `Over ${formatAs("count", orders)} ${orders === 1 ? words.noun.one : words.noun.many}`;
};

/** A chart's source line: how many orders its rows stand for. A list of orders is as long as was asked, so it is not counted. */
export function sourceOf(rows: readonly Row[], words: Pick<IndustryWords, "noun">, mayGoWrong = false): string {
  const orders = rows.reduce((sum, row) => sum + (num(row.orders) ?? 0), 0);
  const isList = rows.length > 0 && "decision_id" in rows[0];
  const many = `${words.noun.many}${mayGoWrong ? " that may go wrong" : ""}`;
  const counted = isList
    ? `${capital(rowsAre(rows[0].sort))} of your stored ${many}`
    : orders
      ? `${formatAs("count", orders)} stored ${orders === 1 ? words.noun.one : words.noun.many}${mayGoWrong ? " that may go wrong" : ""}`
      : `Your stored ${many}`;
  return `${counted}, asked again each time the screen is shown.`;
}

/** A `breakdown` row's group, in plain words. */
export function groupName(words: IndustryWords, row: Row): string {
  const group = text(row.group);
  if (group === "everything else") return "Everything else";
  switch (row.by) {
    case "status":
      return statusName(words, group);
    case "column":
      return valueText(words, text(row.column), group);
    case "fix":
      if (group === "no fix") return "No fix";
      return group
        .split(", ")
        .map((part) => {
          const [column, value] = part.split(" = ");
          return value === undefined ? part : fixOf(words, column, value).name;
        })
        .join(", ");
    default:
      return problemOf(words, group).short;
  }
}

const WHAT: Record<string, string> = {
  at_stake_usd: "the most money at stake",
  worth_usd: "the most worth",
  cost_usd: "the highest cost",
  certainty: "the highest certainty",
  check_ms: "the slowest checks",
};

const ADDS = ["orders", "at_stake_usd", "worth_usd", "cost_usd"];

export interface Named {
  label: string;
  value: number | null;
}

export function leadFinding(items: readonly Named[], measure: unknown, words: IndustryWords): string {
  const known = items.flatMap((item) => (item.value === null ? [] : [{ label: item.label, value: item.value }]));
  if (!known.length) return "";
  const most = Math.max(...known.map((item) => item.value));
  const figure = figureOf(measure, most);
  if (most <= 0) return `No group is above ${figure}`;
  const level = known.filter((item) => figureOf(measure, item.value) === figure);
  if (known.length === 1) {
    // Only what adds up has an "all"; an average is said with what it measures.
    return ADDS.includes(String(measure)) ? `All of it is ${known[0].label}: ${figure}` : `${known[0].label}: ${figure} ${measureName(words, measure).toLowerCase()}`;
  }
  if (level.length === 2) return `${level[0].label} and ${level[1].label} are level at ${figure}`;
  if (level.length > 2) return `Several are level at ${figure}`;
  return `${level[0].label} has ${WHAT[String(measure)] ?? `the most ${words.noun.many}`}: ${figure}`;
}

/** Of figures that add up. */
export function shareFinding(items: readonly Named[], measure: unknown, words: IndustryWords, mayGoWrong = false): string {
  const total = items.reduce((sum, item) => sum + Math.max(0, item.value ?? 0), 0);
  if (total <= 0) return "";
  const share = (item: Named) => formatAs("percent", Math.max(0, item.value ?? 0) / total);
  const top = items.reduce((best, item) => ((item.value ?? 0) > (best.value ?? 0) ? item : best));
  const whole: Record<string, string> = { at_stake_usd: "the money at stake", worth_usd: "the worth", cost_usd: "the cost" };
  const money = whole[String(measure)];
  // What has nothing wrong is not in the whole, so the whole is named for what is.
  const of = money ? `${money}${mayGoWrong ? ` on ${words.noun.many} that may go wrong` : ""}` : mayGoWrong ? `the ${words.noun.many} that may go wrong` : `all ${words.noun.many}`;
  const level = items.filter((item) => share(item) === share(top));
  if (level.length === 2) return `${level[0].label} and ${level[1].label} are level at ${share(top)} of ${of}`;
  if (level.length > 2) return `Several are level at ${share(top)} of ${of}`;
  return `${top.label} is ${share(top)} of ${of}`;
}

const SPARE = ["series-6", "series-5", "series-4", "series-3"] as const;

/** A ring has three parts at most, the two largest and the rest, and no two in one colour. */
export function ringParts(groups: readonly Datum[]): Datum[] {
  const sorted = [...groups].sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
  const rest: Datum = { id: "rest", label: "All others", value: sorted.slice(2).reduce((sum, group) => sum + (group.value ?? 0), 0) };
  const parts = sorted.length > 3 ? [...sorted.slice(0, 2), rest] : sorted;
  // Grey is the rest's alone, so it never takes a colour that means something.
  const used = new Set<string>(sorted.length > 3 ? ["series-none"] : []);
  return parts.map((part, at) => {
    if (part === rest) return { ...part, color: "series-none" };
    const wanted = part.color ?? (`series-${at + 1}` as Datum["color"] & string);
    const color = used.has(wanted) ? SPARE.find((spare) => !used.has(spare) && !parts.some((other) => other.color === spare))! : wanted;
    used.add(color);
    return { ...part, color };
  });
}

/** `values` run from the oldest stretch to the newest. */
export function trendFinding(values: readonly (number | null)[], measure: unknown, words: IndustryWords): string {
  const known = values.filter((value): value is number => value !== null);
  if (!known.length) return "";
  const name = measureName(words, measure);
  const from = figureOf(measure, known[0]);
  const to = figureOf(measure, known[known.length - 1]);
  if (known.length === 1) return `${name}: ${from} in the only stretch so far`;
  if (from === to) return `${name} is ${to} in the newest stretch, as in the oldest`;
  return `${name} went from ${from} in the oldest stretch to ${to} in the newest`;
}

/** Which rows an `orders` query gave. How many is the model's choice, so it is never said. */
export function rowsAre(sort: unknown): string {
  const names: Record<string, string> = { at_stake_usd: "the largest at stake", worth_usd: "those worth most to fix", certainty: "the most certain" };
  return names[String(sort)] ?? "the newest";
}

export const nameOf = (words: IndustryWords, row: Row): string => rowName(words, text(row.external_row_id));

export function largestFinding(rows: readonly Row[], words: IndustryWords): string {
  if (!rows.length) return "";
  const most = Math.max(...rows.map((row) => num(row.at_stake_usd) ?? 0));
  const level = rows.filter((row) => usd(num(row.at_stake_usd) ?? 0) === usd(most));
  if (level.length === 2) return `${nameOf(words, level[0])} and ${nameOf(words, level[1])} are level at ${usd(most)} at stake`;
  if (level.length > 2) return `Several are level at ${usd(most)} at stake, the most of any`;
  return `${nameOf(words, level[0])} has the most at stake: ${usd(most)}`;
}

/** Problem by how it ended, as shares of the rows given: their number is the model's choice, so none is counted out. */
export function gridOf(all: readonly Row[], words: IndustryWords) {
  const rows = mayGoWrongOnly(all);
  const names = (key: (row: Row) => string) => [...new Set(rows.map(key))];
  const problem = (row: Row) => problemOf(words, text(row.problem)).short;
  const status = (row: Row) => statusName(words, text(row.status));
  const columns = names(status);
  const lines = names(problem).map((label) => {
    const cells = columns.map((column) => ({ value: rows.filter((row) => problem(row) === label && status(row) === column).length / rows.length }));
    return { id: label, label, cells };
  });
  const pairs = lines.flatMap((line) => line.cells.map((cell, at) => ({ value: cell.value, label: line.label, column: columns[at] })));
  const top = pairs.reduce((best, pair) => (pair.value > best.value ? pair : best), { value: 0, label: "", column: "" });
  const level = pairs.filter((pair) => pair.value === top.value);
  const said = level.length === 1 ? `the commonest pair is ${top.label} and “${top.column}”` : `${level.length} pairs are level at ${formatAs("percent", top.value)}`;
  const finding = top.value ? `Among ${rowsAre(rows[0]?.sort)}, ${said}` : "";
  return { columns, lines, finding };
}

/** Ten equal ranges of certainty. */
export function spreadOf(rows: readonly Row[]) {
  const bins = Array.from({ length: 10 }, (_, at) => ({ label: `${at * 10} to ${at * 10 + 10}`, value: 0 }));
  for (const row of rows) {
    const share = num(row.certainty);
    if (share !== null) bins[Math.min(9, Math.max(0, Math.floor(share * 10)))].value += 1 / rows.length;
  }
  const top = bins.reduce((best, bin) => (bin.value > best.value ? bin : best));
  const level = bins.filter((bin) => Math.abs(bin.value - top.value) < 1e-9);
  const said =
    level.length === 1
      ? `the certainty was most often ${top.label}%`
      : level.length === 2
        ? `the certainty was as often ${level[0].label}% as ${level[1].label}%`
        : "no one range of certainty is the commonest";
  const finding = top.value ? `Among ${rowsAre(rows[0]?.sort)}, ${said}` : "";
  return { bins, finding };
}

export const spreadTable = (bins: readonly { label: string; value: number }[], words: IndustryWords): TableData => ({
  head: ["Certainty", `Share of the ${words.noun.many} shown`],
  rows: bins.map((bin) => [`${bin.label}%`, formatAs("percent", bin.value)]),
});

/** What the dots draw: each order's chance of trouble, money at stake and the worth of its fix. */
export const dotsTable = (rows: readonly Row[], words: IndustryWords): TableData => ({
  head: [words.noun.id, "Problem", "Chance of trouble", "At stake", "Worth of the fix"],
  rows: rows.map((row) => [
    nameOf(words, row),
    problemOf(words, text(row.problem)).short,
    formatAs("percent", num(row.chance_bad)),
    figureOf("at_stake_usd", row.at_stake_usd),
    figureOf("worth_usd", row.worth_usd),
  ]),
});

/** The values behind any tool's rows, for the Table piece and every chart's own table. */
export function tableOf(rows: readonly Row[], words: IndustryWords): { head: string[]; rows: string[][] } {
  const first = rows[0];
  if (!first) return { head: [], rows: [] };
  if ("group" in first) {
    const head = [first.by === "status" ? "What happened" : first.by === "fix" ? "Fix" : first.by === "column" ? "Value" : "Problem", measureName(words, first.measure)];
    const counted = first.measure !== "orders";
    return {
      head: counted ? [...head, capital(words.noun.many)] : head,
      rows: rows.map((row) => [groupName(words, row), figureOf(row.measure, row.value), ...(counted ? [figureOf("orders", row.orders)] : [])]),
    };
  }
  if ("first" in first) {
    return { head: [capital(words.noun.many), measureName(words, first.measure)], rows: rows.map((row) => [`${row.first} to ${row.last}`, figureOf(row.measure, row.value)]) };
  }
  if ("decision_id" in first) {
    return {
      head: [words.noun.id, "Problem", "What happened", "At stake"],
      rows: rows.map((row) => [nameOf(words, row), problemOf(words, text(row.problem)).short, statusName(words, text(row.status)), figureOf("at_stake_usd", row.at_stake_usd)]),
    };
  }
  if ("p50_ms" in first) {
    return {
      head: ["Step", "Times run", "Usual time", "Slow time", "Errors"],
      rows: rows.map((row) => [STEP_WORDS[text(row.name) as keyof typeof STEP_WORDS] ?? capital(text(row.name).replaceAll("_", " ")), figureOf("orders", row.runs), figureOf("check_ms", row.p50_ms), figureOf("check_ms", row.p95_ms), figureOf("orders", row.errors)]),
    };
  }
  const keys = Object.keys(first).filter((key) => key in FORMATS);
  return { head: keys.map((key) => measureName(words, key)), rows: rows.map((row) => keys.map((key) => figureOf(key, row[key]))) };
}
