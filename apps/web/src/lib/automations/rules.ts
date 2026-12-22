/** A rule in words, and what can be chosen while writing one. */
import type { AutomationCreate, Condition } from "../api/types.ts";
import { usd } from "../format.ts";
import { columnName, problemOf, valueText, type IndustryWords, type Unit } from "../labels/index.ts";
import { fromName } from "../labels/text.ts";

export interface Column {
  name: string;
  kind: string;
  values?: readonly (string | number)[];
}

export interface Choice {
  key: string;
  field: Condition["field"];
  column: string | null;
  label: string;
  kind: "number" | "name";
  /** What a name can be; empty for numbers. */
  values: readonly { value: string; raw: string | number; label: string }[];
  /** The unit of one of the business's own number columns. */
  unit?: Unit;
}

export const OUTCOME_WORDS: Record<AutomationCreate["outcome"], string> = { start_fix: "start the fix", ask_person: "ask a person", note_only: "only note it" };
export const OPERATOR_WORDS: Record<Condition["op"], string> = { is: "is", is_not: "is not", over: "is over", under: "is under" };

const NUMBERS = {
  at_stake_usd: "the amount at stake",
  fix_cost_usd: "the cost of the fix",
  worth_usd: "what the fix is worth",
  certainty: "the certainty",
  unusual_score: "how unusual it looks",
} as const;

/** These two are stored from 0 to 1 and read as "85 in 100". */
export const isShare = (field: Condition["field"]) => field === "certainty" || field === "unusual_score";
export const isMoney = (field: Condition["field"]) => field === "at_stake_usd" || field === "fix_cost_usd" || field === "worth_usd";

export const keyOf = (c: Pick<Condition, "field" | "column">) => (c.field === "column" ? `column:${c.column}` : c.field);

export const operatorsFor = (kind: Choice["kind"]): readonly Condition["op"][] => (kind === "number" ? ["over", "under"] : ["is", "is_not"]);

/** Only what the API will take: numbers, the policy's problems, and columns the orders hold that are not the answer. */
export function choicesFor(words: IndustryWords, problems: readonly string[], columns: readonly Column[], outcomes: readonly (string | null)[]): Choice[] {
  const problem: Choice = { key: "problem", field: "problem", column: null, label: "the problem", kind: "name", values: problems.map((key) => ({ value: key, raw: key, label: problemOf(words, key).name })) };
  const numbers = (Object.keys(NUMBERS) as (keyof typeof NUMBERS)[]).map((field): Choice => ({ key: field, field, column: null, label: NUMBERS[field], kind: "number", values: [] }));
  const own = columns
    .filter((column) => !outcomes.includes(column.name) && (column.kind === "numeric" || (column.kind === "categorical" && (column.values?.length ?? 0) > 0)))
    .map((column): Choice => ({
      key: `column:${column.name}`,
      field: "column",
      column: column.name,
      label: columnName(words, column.name),
      unit: column.kind === "numeric" ? (Object.hasOwn(words.columns, column.name) ? words.columns[column.name].unit : fromName(column.name).unit) : undefined,
      kind: column.kind === "numeric" ? "number" : "name",
      values: column.kind === "numeric" ? [] : (column.values ?? []).map((value) => ({ value: String(value), raw: value, label: valueText(words, column.name, value) })),
    }));
  return [...(problems.length ? [problem] : []), ...numbers, ...own];
}

export function startCondition(choice: Choice): Condition {
  const { field, column, kind } = choice;
  // Nobody can guess a usual figure for a column of the business's own, so its box starts empty.
  const number = field === "column" ? "" : isShare(field) ? 0.8 : field === "fix_cost_usd" ? 10 : 100;
  return { field, column, op: operatorsFor(kind)[0], value: kind === "number" ? number : (choice.values[0]?.raw ?? "") };
}

const UNIT_AFTER: Partial<Record<Unit, string>> = { share: "%", "%": "%", min: "minutes", hour: "hours", day: "days", km: "km", "°C": "°C", GB: "GB", "mm/s": "mm/s", cycle: "cycles" };

/** How a number is typed: what stands around the box, and what a stored value is multiplied by. Only shares are stored from 0 to 1. */
export function numberBox(field: Condition["field"], unit?: Unit): { before: string | null; after: string | null; scale: number } {
  if (isShare(field)) return { before: null, after: "in 100", scale: 100 };
  return { before: isMoney(field) || unit === "usd" ? "$" : null, after: (unit && UNIT_AFTER[unit]) ?? null, scale: unit === "share" ? 100 : 1 };
}

// Names and values keep their own capitals, set apart by quotes: they are stand-alone labels, not parts of a sentence.
const quoted = (text: string) => `“${text}”`;

export function valueWords(words: IndustryWords, c: Condition): string {
  if (c.field === "problem") return quoted(problemOf(words, String(c.value)).name);
  if (c.field === "column") {
    const said = valueText(words, c.column ?? "", c.value);
    return c.op === "is" || c.op === "is_not" ? quoted(said) : said;
  }
  const value = Number(c.value);
  if (isShare(c.field)) return `${Math.round(value * 100)} in 100`;
  return usd(value, Number.isInteger(value) ? 0 : 2);
}

export const subjectWords = (words: IndustryWords, c: Condition): string =>
  c.field === "column" ? quoted(columnName(words, c.column ?? "")) : c.field === "problem" ? "the problem" : NUMBERS[c.field];

export const conditionWords = (words: IndustryWords, c: Condition): string => `${subjectWords(words, c)} ${OPERATOR_WORDS[c.op]} ${valueWords(words, c)}`;

export const ruleSentence = (words: IndustryWords, rule: Pick<AutomationCreate, "conditions" | "outcome">): string =>
  `When ${rule.conditions.map((c) => conditionWords(words, c)).join(" and ")}, ${OUTCOME_WORDS[rule.outcome]}.`;

/** Two ready rules from this business' own problems and values, for an empty list. */
export function examplesFor(choices: readonly Choice[], safe: readonly string[]): AutomationCreate[] {
  const problem = choices.find((c) => c.field === "problem");
  const risky = problem?.values.find((v) => !safe.includes(v.value));
  const amount = choices.find((c) => c.field === "at_stake_usd")!;
  const cost = choices.find((c) => c.field === "fix_cost_usd")!;
  const first: AutomationCreate = {
    conditions: [...(risky ? [{ ...startCondition(problem!), value: risky.raw }] : []), { ...startCondition(amount), value: 500 }],
    outcome: "ask_person",
    is_enabled: true,
  };
  const second: AutomationCreate = { conditions: [{ ...startCondition(cost), op: "under", value: 5 }], outcome: "start_fix", is_enabled: true };
  return [first, second];
}

/** The ids with `id` moved `by` places, held inside the list. */
export function moved(ids: readonly string[], id: string, by: number): string[] {
  const from = ids.indexOf(id);
  if (from < 0) return [...ids];
  const next = ids.filter((other) => other !== id);
  next.splice(Math.min(next.length, Math.max(0, from + by)), 0, id);
  return next;
}
