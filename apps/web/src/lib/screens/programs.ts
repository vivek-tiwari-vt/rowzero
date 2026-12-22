/** Screens that need no key: the prepared ones and what the chart builder writes. All pass the API's check. */

export interface Prepared {
  key: string;
  name: string;
  question: string;
  /** What `main` draws, alone: the small preview. */
  preview: string;
  program: string;
}

const query = (name: string, tool: string, params: string) => `${name} = Query("${tool}", {${params}}, {rows: []})`;

/** `main` is the chart that tells this screen from the others: its own line first, then its queries. */
function prepared(key: string, name: string, question: string, top: string, main: readonly string[], more: readonly string[]): Prepared {
  const first = main[0].slice(0, main[0].indexOf(" "));
  return {
    key,
    name,
    question,
    preview: [`root = Screen([${first}])`, ...main].join("\n"),
    program: [`root = Screen([${top}])`, ...main, ...more].join("\n"),
  };
}

export const PREPARED: readonly Prepared[] = [
  prepared(
    "money",
    "Where the money is",
    "Which problems put the most money at stake?",
    "figures, main, detail",
    ['main = Bars("Money at stake by problem", cost.rows)', query("cost", "breakdown", 'measure: "at_stake_usd", group_by: "problem"')],
    [
      "figures = Row([stake, worth, price])",
      'stake = Figure("Money at stake", all.rows, "at_stake_usd")',
      'worth = Figure("Expected worth of started fixes", all.rows, "worth_usd")',
      'price = Figure("Cost of started fixes", all.rows, "cost_usd")',
      'detail = Table("The same, problem by problem", cost.rows)',
      query("all", "totals", ""),
    ],
  ),
  prepared(
    "happened",
    "What happened to them",
    "How many were fine, fixed, or still wait?",
    "main, latest",
    ['main = Ring("What happened to them", ends.rows)', query("ends", "breakdown", 'group_by: "status"')],
    ['latest = OrderList("The newest", newest.rows)', query("newest", "orders", 'limit: 10, sort: "newest"')],
  ),
  prepared(
    "time",
    "Money at stake over time",
    "Is more or less at stake than before?",
    "figures, main",
    ['main = Trend("Money at stake, stretch by stretch", line.rows)', query("line", "trend", 'measure: "at_stake_usd", points: 12')],
    [
      "figures = Row([stake, sure])",
      'stake = Figure("Money at stake", all.rows, "at_stake_usd")',
      'sure = Figure("Certainty", all.rows, "certainty")',
      query("all", "totals", ""),
    ],
  ),
  prepared(
    "outcomes",
    "Which problem ends how",
    "What happens to each kind of problem?",
    "main, split",
    ['main = HeatGrid("Problems and what happened to them", newest.rows)', query("newest", "orders", 'limit: 50, sort: "newest"')],
    ['split = Bars("How many by problem", found.rows)', query("found", "breakdown", 'group_by: "problem"')],
  ),
  prepared(
    "first",
    "What to look at first",
    "What is both costly and likely to go wrong?",
    "pick, main, list",
    ['main = Dots("Chance of trouble against money at stake", top.rows)', query("top", "orders", 'limit: 50, sort: "at_stake_usd", problem: $problem')],
    [
      "pick = Choice($problem, found.rows.group)",
      'list = OrderList("Largest at stake", few.rows)',
      query("few", "orders", 'limit: 10, sort: "at_stake_usd", problem: $problem'),
      query("found", "breakdown", 'group_by: "problem"'),
    ],
  ),
  prepared(
    "sure",
    "How sure it was",
    "How certain were the answers?",
    "main, byproblem",
    ['main = Spread("How certain the answers were", newest.rows)', query("newest", "orders", 'limit: 50, sort: "newest"')],
    ['byproblem = Bars("Certainty by problem", found.rows)', query("found", "breakdown", 'measure: "certainty", group_by: "problem"')],
  ),
];

export const MEASURES = {
  at_stake_usd: "money at stake",
  orders: "how many",
  worth_usd: "worth",
  cost_usd: "cost",
  certainty: "certainty",
  check_ms: "check time",
} as const;
export const GROUPS = { problem: "by problem", status: "by what happened", fix: "by fix", column: "by a column", time: "over time" } as const;
export const SHAPES = { bars: "bars", ring: "a ring", line: "a line", table: "a table" } as const;

export type Measure = keyof typeof MEASURES;
export type By = keyof typeof GROUPS;
export type As = keyof typeof SHAPES;

export interface Built {
  measure: Measure;
  by: By;
  /** Only with `by` "column". */
  column: string;
  as: As;
}

/** Shares of a whole only mean something for figures that add up. */
const ADDS: readonly Measure[] = ["orders", "at_stake_usd", "worth_usd", "cost_usd"];

export function shapesFor(measure: Measure, by: By): As[] {
  // A stretch is a fixed number of orders, so how many over time says nothing.
  if (by === "time") return measure === "orders" ? [] : ["line", "table"];
  return ADDS.includes(measure) ? ["bars", "ring", "table"] : ["bars", "table"];
}

/** The column to group by: the address's, else the last one chosen, else the first. Until the columns are known (null) the address is believed. */
export function columnFor(asked: string, last: string, columns: readonly string[] | null): string {
  if (!columns) return asked || last;
  return [asked, last].find((column) => columns.includes(column)) ?? columns[0] ?? "";
}

/** The same choice, with a grouping and a shape that make sense for it. */
export function fitted(choice: Built): Built {
  const shapes = shapesFor(choice.measure, choice.by);
  if (!shapes.length) return { ...choice, by: "problem", as: "bars" };
  return shapes.includes(choice.as) ? choice : { ...choice, as: shapes[0] };
}

const PIECES: Record<As, string> = { bars: "Bars", ring: "Ring", line: "Trend", table: "Table" };

/** The longest title the API keeps. */
const MOST_TITLE = 80;

/** A question as a title: cut between words, and saying so. */
export function shortTitle(question: string): string {
  if (question.length <= MOST_TITLE) return question;
  const head = question.slice(0, MOST_TITLE - 1).replace(/[\uD800-\uDBFF]$/, "");
  const end = head.lastIndexOf(" ");
  return `${(end > 0 ? head.slice(0, end) : head).trimEnd()}…`;
}

/** `columnName` is the column in plain words. A digit would be refused, so none is kept. */
export function titleOf({ measure, by }: Built, columnName = ""): string {
  const what = MEASURES[measure];
  const named = /\p{N}/u.test(columnName) || !columnName ? "the chosen column" : columnName.toLowerCase();
  const start = `${what.charAt(0).toUpperCase()}${what.slice(1)}`;
  const title = `${start} ${by === "column" ? `by ${named}` : GROUPS[by]}`;
  return title.length > MOST_TITLE ? `${start} by the chosen column` : title;
}

export function programFor(choice: Built, columnName?: string): string {
  const { measure, by, column, as } = fitted(choice);
  const params =
    by === "time"
      ? `measure: "${measure}", points: 12`
      : `measure: "${measure}", group_by: "${by}"${by === "column" ? `, column: ${JSON.stringify(column)}` : ""}`;
  // Named after its tool: a query that keeps its name hands the last tool's rows to the next chart while it asks.
  const data = by === "time" ? "trend" : "groups";
  return [
    "root = Screen([chart])",
    `chart = ${PIECES[as]}(${JSON.stringify(titleOf({ measure, by, column, as }, columnName))}, ${data}.rows)`,
    query(data, by === "time" ? "trend" : "breakdown", params),
  ].join("\n");
}

/** For `?screen=`: the choices, never program text. */
export const keyOf = ({ measure, by, column, as }: Built): string => `built.${measure}.${by}.${as}${by === "column" ? `.${column}` : ""}`;

/** Null when it is no chart the builder offers. */
export function builtFrom(key: string): Built | null {
  const [head, measure, by, as, ...column] = key.split(".");
  if (head !== "built" || !Object.hasOwn(MEASURES, measure ?? "") || !Object.hasOwn(GROUPS, by ?? "") || !Object.hasOwn(SHAPES, as ?? "")) return null;
  const choice: Built = { measure: measure as Measure, by: by as By, as: as as As, column: column.join(".") };
  if (choice.by === "column" ? !choice.column : choice.column) return null;
  return shapesFor(choice.measure, choice.by).includes(choice.as) ? choice : null;
}

/** While a screen is written: the names it has used for pieces but not yet written. Queries are read with a dot. */
export const piecesToCome = (program: string, unresolved: readonly string[]): number =>
  new Set(unresolved.filter((name) => !name.startsWith("$") && !new RegExp(`(?<![A-Za-z0-9_])${name}\\.`).test(program))).size;
