import type { ColumnProfile, Decision, Lever } from "../api/types.ts";
import type { Tone } from "../palette.ts";
import { clinical_readmission } from "./clinical_readmission.ts";
import { cnc_yield_guard } from "./cnc_yield_guard.ts";
import { fintech_checkout } from "./fintech_checkout.ts";
import { nebius_gpu_finops } from "./nebius_gpu_finops.ts";
import { saas_churn_guard } from "./saas_churn_guard.ts";
import { supply_chain_tariff } from "./supply_chain_tariff.ts";
import { capital, column as columnOf, format, fromName, spaced } from "./text.ts";

/** "order", "orders", "Order" as in "Order 121". */
export interface Noun {
  one: string;
  many: string;
  id: string;
}

export interface ProblemWords {
  name: string;
  short: string;
  plain: string;
  safe: boolean;
}

export type Unit = "usd" | "km" | "min" | "hour" | "day" | "%" | "share" | "°C" | "GB" | "mm/s" | "cycle" | "id";

export interface ColumnWords {
  name: string;
  /** The value as part of a sentence. */
  reading: (value: unknown) => string;
  order: number;
  unit?: Unit;
}

export interface FixWords {
  name: string;
  doing: string;
  done: string;
}

export interface IndustryWords {
  business: string;
  noun: Noun;
  /** An industry's own ids look like "CHK-S121"; only those are shortened. */
  idPrefix?: string;
  /** A good ending, to read after "chance": "the order is genuine". */
  goesWell: string;
  problems: Record<string, ProblemWords>;
  columns: Record<string, ColumnWords>;
  values: Record<string, Record<string, string>>;
  fixes: Record<string, Record<string, FixWords>>;
}

/** From a `WorkspaceDetail`: `policy.class_definitions`, `policy.safe_classes`, `schema_profile.columns`, `controllable_levers`. */
export interface TableDetail {
  classes: Readonly<Record<string, string>>;
  safe_classes: readonly string[];
  columns: readonly Pick<ColumnProfile, "name" | "kind">[];
  levers: readonly Lever[];
}

const INDUSTRIES: Record<string, IndustryWords> = {
  fintech_checkout,
  clinical_readmission,
  cnc_yield_guard,
  nebius_gpu_finops,
  saas_churn_guard,
  supply_chain_tariff,
};

const own = <T>(record: Record<string, T>, key: string): T | undefined =>
  Object.hasOwn(record, key) ? record[key] : undefined;

/** A copy of an industry keeps all its problems' names and most of its columns. */
function copiedFrom({ classes, columns }: TableDetail): IndustryWords | undefined {
  const problems = Object.keys(classes);
  if (problems.length === 0) return undefined;
  return Object.values(INDUSTRIES).find(
    (words) =>
      problems.every((key) => Object.hasOwn(words.problems, key)) &&
      columns.filter(({ name }) => Object.hasOwn(words.columns, name)).length > columns.length / 2,
  );
}

/** At most 16 characters, and "…" says when words are missing. */
function short(name: string): string {
  if (name.length <= 16) return name;
  const cut = name.slice(0, 16);
  const space = cut.lastIndexOf(" ");
  return `${cut.slice(0, space > 0 ? space : 15)}…`;
}

function ownProblem(key: string, description = "", safe = false): ProblemWords {
  const name = capital(spaced(key));
  return { name, short: short(name), plain: description || `Looks like “${name}”.`, safe };
}

/** Two problems must never share a short name: drop shared first words (keeping one for sense), and failing that keep the full name. */
function tellApart(problems: ProblemWords[]): void {
  const clashes = () =>
    [...new Set(problems.map((problem) => problem.short))]
      .map((label) => problems.filter((problem) => problem.short === label))
      .filter((group) => group.length > 1);
  for (const group of clashes()) {
    const split = group.map((problem) => problem.name.split(" "));
    let shared = 0;
    while (split.every((parts) => parts.length > shared + 1 && parts[shared] === split[0]![shared])) shared += 1;
    group.forEach((problem, index) => (problem.short = short(capital(split[index]!.slice(Math.max(shared - 1, Math.min(shared, 1))).join(" ")))));
  }
  for (const problem of clashes().flat()) problem.short = problem.name;
}

const UNIT_WORDS: Partial<Record<Unit, string>> = { usd: "dollars", km: "kilometres", min: "minutes", hour: "hours", day: "days", "%": "percent" };

function ownColumns(columns: TableDetail["columns"]): Record<string, ColumnWords> {
  const read = columns.map(({ name, kind }) => ({ stored: name, kind, ...fromName(name) }));
  return Object.fromEntries(
    read.map(({ stored, kind, name, unit, sentence }, position) => {
      // "discount_usd" beside "discount_pct" needs its unit to stay apart.
      const added = read.filter((other) => other.name === name).length > 1 && unit ? UNIT_WORDS[unit] : undefined;
      const full = added ? `${name} in ${added}` : name;
      return [stored, columnOf(full, position, added ? `${full.toLowerCase()}: {}` : sentence, kind === "id" ? "id" : unit)];
    }),
  );
}

export function wordsFor(slug: string, detail?: TableDetail): IndustryWords {
  const known = own(INDUSTRIES, slug) ?? (detail && copiedFrom(detail));
  if (known) {
    if (!detail) return known;
    // What counts as fine is the business's own choice.
    const problems = Object.entries(known.problems).map(([key, problem]) => [key, { ...problem, safe: detail.safe_classes.includes(key) }]);
    return { ...known, problems: Object.fromEntries(problems) };
  }
  const problems = Object.fromEntries(
    Object.entries(detail?.classes ?? {}).map(([key, description]) => [key, ownProblem(key, description, detail?.safe_classes.includes(key))]),
  );
  tellApart(Object.values(problems));
  return {
    business: capital(spaced(slug)),
    noun: { one: "row", many: "rows", id: "Row" },
    goesWell: "it goes well",
    problems,
    columns: ownColumns(detail?.columns ?? []),
    values: {},
    fixes: {},
  };
}

export const problemOf = (words: IndustryWords, key: string): ProblemWords => own(words.problems, key) ?? ownProblem(key);

export const columnName = (words: IndustryWords, column: string): string =>
  own(words.columns, column)?.name ?? fromName(column).name;

/** A note may end "; operator set <column> to <value>": say what was done instead. */
function noted(words: IndustryWords, value: unknown): unknown {
  if (typeof value !== "string") return value;
  return value.replace(/; operator set (\w+) to (\S+)$/, (_, column: string, to: string) => {
    const { done } = fixOf(words, column, to);
    return `; ${done.charAt(0).toLowerCase()}${done.slice(1)}`;
  });
}

export function valueText(words: IndustryWords, column: string, value: unknown): string {
  const known = own(words.columns, column);
  return format(noted(words, value), known ? known.unit : fromName(column).unit, own(words.values, column));
}

export function reading(words: IndustryWords, column: string, value: unknown): string {
  const known = own(words.columns, column);
  if (known) return known.reading(noted(words, value));
  const read = fromName(column);
  return columnOf(read.name, 0, read.sentence, read.unit, own(words.values, column)).reading(noted(words, value));
}

export function fixOf(words: IndustryWords, column: string, value: unknown): FixWords {
  const options = own(words.fixes, column);
  const known = options && own(options, String(value));
  if (known) return known;
  const name = columnName(words, column);
  const to = `${name.toLowerCase()} to ${valueText(words, column, value)}`;
  return { name: `${name}: ${valueText(words, column, value)}`, doing: `Changing ${to}`, done: `Changed ${to}` };
}

/** `p` is a fraction; the word follows the whole percent the reader sees. */
export function certainty(p: number): "may be" | "probably" | "very likely" {
  const percent = Math.round(p * 100);
  if (percent > 85) return "very likely";
  return percent >= 60 ? "probably" : "may be";
}

const OUTCOMES: Record<Decision["execution_status"], { word: string; tone: Tone }> = {
  no_action: { word: "Fine", tone: "neutral" },
  no_viable_action: { word: "No fix", tone: "neutral" },
  shadow_logged: { word: "Only noted", tone: "neutral" },
  awaiting_approval: { word: "Needs you", tone: "warn" },
  auto_executed: { word: "Started a fix", tone: "neutral" },
  approved: { word: "Approved", tone: "neutral" },
  declined: { word: "Declined", tone: "neutral" },
};

export const isOutcome = (text: string): text is Decision["execution_status"] => Object.hasOwn(OUTCOMES, text);

/** The words are the same in every industry today; `words` keeps the call like its neighbours. */
export function outcomeText(words: IndustryWords, outcome: Decision["execution_status"]): { word: string; tone: Tone } {
  return OUTCOMES[outcome];
}

/** "CHK-S121" and the API's "row-121" are "Order 121". Any other id is kept whole, so no two rows share a name. */
export function rowName(words: IndustryWords, externalId: string): string {
  const split = words.idPrefix ? `|${words.idPrefix}-[AVSH]0*` : "";
  const number = new RegExp(`^(?:row-|api-${split})(\\d+)$`).exec(externalId)?.[1];
  return `${words.noun.id} ${number ?? externalId}`.trim();
}
