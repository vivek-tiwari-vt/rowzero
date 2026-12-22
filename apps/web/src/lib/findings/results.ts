/**
 * The figures of Results. `points` can be cut to the newest and filtered, so everything built from them follows the
 * page's range and filter; fixes, values and certainty come from the server over every stored order.
 */
import type { Insights } from "../api/types.ts";
import { atRisk, fromPoint } from "../arrivals.ts";
import { formatAs, usd } from "../format.ts";
import type { FigureTileData } from "../charts.ts";
import { isOutcome, outcomeText, type IndustryWords } from "../labels/index.ts";
import type { Reading } from "../stretch.ts";
import type { Noun } from "./record.ts";

export type Point = Insights["points"][number];
export type Status = Point["status"];

/** As EXECUTED in services/workspaces.py. */
const STARTED: ReadonlySet<Status> = new Set<Status>(["auto_executed", "approved"]);
const FINE_STATUS: Status = "no_action";
const MOST_RUNS = 24;

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const count = (value: number) => formatAs("count", value);
export const many = (n: number, noun: Noun) => `${count(n)} ${n === 1 ? noun.one : noun.many}`;
const sum = (numbers: readonly number[]) => numbers.reduce((total, one) => total + one, 0);

/** What a mark of a chart narrows the page to. */
export interface Filter {
  problem?: string;
  status?: Status;
  /** Certainty from, up to but not including `to`. */
  sure?: { from: number; to: number };
}

/** The choices of Results that an address holds. A value nobody offers is dropped. */
export function choiceOfAddress(get: (name: string) => string | null, ranges: readonly number[], problems: ReadonlySet<string>): { newest: number; problem?: string; status?: Status } {
  const asked = Number(get("newest"));
  const problem = get("problem");
  const status = get("status");
  return {
    newest: ranges.includes(asked) ? asked : 0,
    ...(problem !== null && problems.has(problem) ? { problem } : {}),
    ...(status !== null && isOutcome(status) ? { status } : {}),
  };
}

export interface Shown {
  /** The newest of the range that pass the filter, oldest first. */
  points: readonly Point[];
  /** The number each has among all orders, from 1, so a stretch stays on its orders as more arrive. */
  numbers: readonly number[];
  /** The whole range before the filter, and how many orders came before it: groups are cut from these. */
  cut: readonly Point[];
  before: number;
}

/** An approved fix is a started one: the two are one outcome on every chart. */
export const asOne = (status: Status): Status => (status === "approved" ? "auto_executed" : status);

export function shownOf(all: readonly Point[], newest: number | null, filter: Filter): Shown {
  const before = newest === null ? 0 : Math.max(0, all.length - newest);
  const cut = all.slice(before);
  const kept = cut.flatMap((point, index) => {
    const passes =
      (filter.problem === undefined || point.problem === filter.problem) &&
      (filter.status === undefined || asOne(point.status) === asOne(filter.status)) &&
      (filter.sure === undefined || (point.certainty >= filter.sure.from && point.certainty < filter.sure.to));
    return passes ? [{ point, number: before + index + 1 }] : [];
  });
  return { points: kept.map((one) => one.point), numbers: kept.map((one) => one.number), cut, before };
}

/** Expected worth of the fixes started, so far. `worth_usd` of any other order is only what its best fix would be worth. */
export function worthSoFar(points: readonly Point[]): number[] {
  let total = 0;
  return points.map((point) => (total += STARTED.has(point.status) ? (point.worth_usd ?? 0) : 0));
}

/** "Order 7", "Orders 1 to 8". */
export const spanOf = (noun: Noun, first: number, last: number) => (first === last ? `${capital(noun.one)} ${first}` : `${capital(noun.many)} ${first} to ${last}`);

export function worthReading({ numbers }: Shown, noun: Noun): Reading {
  return {
    kind: "running",
    step: noun.one,
    over: { counts: numbers.map(() => 1), one: noun.one, many: noun.many },
    span: (from, to) => spanOf(noun, numbers[from]!, numbers[to]!),
  };
}

export function worthFinding(points: readonly Point[], noun: Noun): string {
  if (!points.length) return `No ${noun.many} to show`;
  const started = points.filter((point) => STARTED.has(point.status)).length;
  if (!started) return `No fix has been started on ${points.length === 1 ? `this ${noun.one}` : `these ${many(points.length, noun)}`}`;
  const [fixes, are] = started === 1 ? ["fix", "is"] : ["fixes", "are"];
  return `${count(started)} ${fixes} started, out of ${many(points.length, noun)}, ${are} expected to be worth ${formatAs("usd", worthSoFar(points).at(-1)!)}`;
}

/** Stored orders in the shape of the server's flow, so a cut or filtered set draws the same way. */
export function flowOf(points: readonly Point[]): Insights["flow"] {
  const links = new Map<string, Insights["flow"][number]>();
  const add = (source: string, target: string, usd: number) => {
    const key = `${source} ${target}`;
    const link = links.get(key) ?? { source, target, orders: 0, at_stake_usd: 0 };
    links.set(key, { ...link, orders: link.orders + 1, at_stake_usd: link.at_stake_usd + usd });
  };
  for (const point of points) {
    if (point.status === FINE_STATUS) {
      add("arrived", "fine", 0);
      continue;
    }
    const stage = `problem:${point.problem}`;
    add("arrived", stage, point.at_stake_usd);
    add(stage, asOne(point.status), point.at_stake_usd);
  }
  return [...links.values()];
}

export function flowFinding(points: readonly Point[], noun: Noun): string {
  if (!points.length) return `No ${noun.many} to follow`;
  const wrong = points.filter((point) => fromPoint(point).isProblem);
  if (!wrong.length) return `All ${many(points.length, noun)} looked fine`;
  const started = wrong.filter((point) => STARTED.has(point.status)).length;
  return `${count(wrong.length)} of ${many(points.length, noun)} may go wrong, and a fix was started on ${count(started)}`;
}

export interface Run {
  /** "41–48", the orders' numbers. */
  label: string;
  first: number;
  last: number;
  /** The oldest group, when the range does not divide: it holds fewer, so it is not compared. */
  isShort: boolean;
  /** When its middle order came in. */
  at: string;
  /** Those that pass the filter; none is a real answer. */
  points: Point[];
}

/** Neighbours in groups of one size, cut from the newest order backwards, so the latest group is always full. */
export function runsOf({ points, numbers, cut, before }: Shown): Run[] {
  if (!cut.length) return [];
  const size = Math.ceil(cut.length / MOST_RUNS);
  const total = Math.ceil(cut.length / size);
  const end = before + cut.length;
  const runs = Array.from({ length: total }, (_, index): Run => {
    const last = end - (total - 1 - index) * size;
    const first = Math.max(before + 1, last - size + 1);
    const at = cut[Math.floor((first + last) / 2) - before - 1]!.created_at;
    return { label: first === last ? String(first) : `${first}–${last}`, first, last, isShort: last - first + 1 < size, at, points: [] };
  });
  points.forEach((point, index) => runs[total - 1 - Math.floor((end - numbers[index]!) / size)]!.points.push(point));
  return runs;
}

const joined = (older: Run, newer: Run): Run => ({ ...newer, label: `${older.first}–${newer.last}`, first: older.first, points: [...older.points, ...newer.points] });

/**
 * A group with fewer orders than half a full one is joined to its neighbour: a share of one or two orders is a cliff, not
 * a course. It is the oldest rest, and with a filter any group that few orders pass.
 */
export function joinSmallRest(runs: readonly Run[]): Run[] {
  const newest = runs.at(-1);
  if (!newest) return [];
  const enough = (newest.last - newest.first + 1) / 2;
  const out: Run[] = [];
  let held: Run | null = null;
  for (const run of runs) {
    held = held ? joined(held, run) : run;
    if (held.points.length < enough) continue;
    out.push(held);
    held = null;
  }
  if (held) out.push(out.length ? joined(out.pop()!, held) : held);
  return out;
}

/** The totals over the orders shown, each with its course over the full groups. */
export function resultsFigures(shown: Shown, noun: Noun): FigureTileData[] {
  const runs = runsOf(shown).filter((run) => !run.isShort);
  const figure = (label: string, format: FigureTileData["format"], measure: (some: readonly Point[]) => number, note: string): FigureTileData => ({
    label,
    format,
    value: measure(shown.points),
    trend: runs.map((run) => measure(run.points)),
    note,
  });
  const over = `Over ${many(shown.points.length, noun)}`;
  return [
    figure("Expected worth of fixes", "usd", (some) => worthSoFar(some).at(-1) ?? 0, over),
    figure("Fixes started", "count", (some) => some.filter((point) => STARTED.has(point.status)).length, over),
    figure("Waiting for you", "count", (some) => some.filter((point) => point.status === "awaiting_approval").length, over),
    figure("At stake", "usd", (some) => atRisk(some.map(fromPoint)).atStake, `In ${noun.many} that may go wrong`),
  ];
}

/** Outcomes as stacked, each in its fixed colour (docs/03 2). The first status of each names it. */
export const OUTCOMES = [
  { id: "started", color: "series-1", statuses: ["auto_executed", "approved"] },
  { id: "waiting", color: "series-2", statuses: ["awaiting_approval"] },
  { id: "declined", color: "series-3", statuses: ["declined"] },
  { id: "nofix", color: "series-4", statuses: ["no_viable_action"] },
  { id: "noted", color: "series-5", statuses: ["shadow_logged"] },
  { id: "fine", color: "series-none", statuses: ["no_action"] },
] as const satisfies readonly { id: string; color: string; statuses: readonly Status[] }[];

export const outcomeColor = (status: Status) => OUTCOMES.find(({ statuses }) => (statuses as readonly Status[]).includes(status))!.color;

/** The share of each group that ended each way, null where a group has no order. An outcome that never happened has no layer. */
export const outcomeSeries = (runs: readonly Run[], words: IndustryWords) =>
  OUTCOMES.map(({ statuses, ...layer }) => ({
    ...layer,
    label: outcomeText(words, statuses[0]).word,
    values: runs.map((run) => (run.points.length ? run.points.filter((point) => (statuses as readonly Status[]).includes(point.status)).length / run.points.length : null)),
  })).filter((layer) => layer.values.some((value) => value !== null && value > 0));

export function outcomesFinding(points: readonly Point[], noun: Noun): string {
  if (!points.length) return `No ${noun.many} to count`;
  const fine = points.filter((point) => point.status === FINE_STATUS).length;
  const waiting = points.filter((point) => point.status === "awaiting_approval").length;
  const lead = `${count(fine)} of ${many(points.length, noun)} needed nothing`;
  return waiting ? `${lead}, ${count(waiting)} still wait for a person` : lead;
}

/** Problems by how many of the orders have them, most first. */
export function problemsIn(points: readonly Point[]): { problem: string; orders: number }[] {
  const found = new Map<string, number>();
  for (const point of points) if (point.status !== FINE_STATUS) found.set(point.problem, (found.get(point.problem) ?? 0) + 1);
  return [...found].map(([problem, orders]) => ({ problem, orders })).sort((a, b) => b.orders - a.orders);
}

/** "More often" needs the later half to hold at least five more orders and half as many again; less than that is noise. */
export function trendsFinding(rows: readonly { name: string; values: readonly number[] }[]): string {
  if (!rows.length) return "No problem has come up";
  const halves = rows.map(({ name, values }) => {
    const middle = Math.floor(values.length / 2);
    return { name, earlier: sum(values.slice(0, middle)), later: sum(values.slice(values.length - middle)), now: sum(values.slice(middle)) };
  });
  const rising = halves.filter(({ earlier, later }) => later - earlier >= 5 && later >= 1.5 * earlier).sort((a, b) => b.later - b.earlier - (a.later - a.earlier))[0];
  if (rising) return `“${rising.name}” is coming up more often than it did`;
  const most = Math.max(0, ...halves.map((row) => row.now));
  if (!most) return "No problem has come up lately";
  const top = halves.filter((row) => row.now === most);
  return top.length > 1 ? `${count(top.length)} problems are level as the commonest now` : `“${top[0]!.name}” is the commonest problem now`;
}

type Fix = Insights["fixes"][number];

/** Fixes that were somewhere the best one, by expected worth per order. A fix only ever an alternative has no average. */
export const bestFixes = (fixes: readonly Fix[], most = 5): Fix[] => fixes.filter((fix) => fix.suggested > 0).sort((a, b) => b.worth_usd - a.worth_usd).slice(0, most);

export function fixFinding(rows: readonly { name: string; worth: number }[]): string {
  const [top, next] = rows;
  if (!top) return "No fix has been the best one yet";
  const lead = `“${top.name}” is worth most, ${formatAs("usd", top.worth)} expected each time`;
  return next && formatAs("usd", next.worth) === formatAs("usd", top.worth) ? `${formatAs("usd", top.worth)} is the most a fix is expected to be worth, and more than one reaches it` : lead;
}

/** `worth` is what is left after the cost, so a fix brings in the two together. */
export const bringsIn = ({ cost, worth }: { cost: number; worth: number }) => cost + worth;

export function costFinding(rows: readonly { name: string; cost: number; worth: number }[]): string {
  if (!rows.length) return "No fix to weigh yet";
  const free = rows.filter((row) => row.cost <= 0).sort((a, b) => b.worth - a.worth)[0];
  if (free) return `“${free.name}” costs nothing and is expected to bring in ${formatAs("usd", bringsIn(free))}`;
  const top = [...rows].sort((a, b) => bringsIn(b) / b.cost - bringsIn(a) / a.cost)[0]!;
  return `“${top.name}” is expected to bring in the most for each dollar it costs, ${usd(bringsIn(top) / top.cost, 2)}`;
}

type Share = Insights["values"][number];

/** The entries of one column, most orders first, each with the share of its orders that had each problem. */
export function valueRows(values: readonly Share[], column: string, problems: readonly string[], most = 8) {
  return values
    .filter((one) => one.column === column && one.orders > 0)
    .sort((a, b) => b.orders - a.orders)
    .slice(0, most)
    .map((one) => ({ value: one.value, orders: one.orders, shares: problems.map((problem) => ({ had: one.problems[problem] ?? 0, share: (one.problems[problem] ?? 0) / one.orders })) }));
}

export function valueFinding(rows: readonly { label: string; shares: readonly { share: number }[] }[], problems: readonly string[]): string {
  let top = { share: 0, label: "", problem: "" };
  for (const row of rows) row.shares.forEach((one, index) => one.share > top.share && (top = { share: one.share, label: row.label, problem: problems[index]! }));
  return top.share ? `With “${top.label}”, ${formatAs("chance", top.share)} looked like “${top.problem}”` : "No entry of this value has looked like a problem";
}

type Bin = Insights["certainty"][number];

/** `was` is the share right among those whose outcome is known; a range with none has no dot. */
export const honestyPoints = (bins: readonly Bin[]) =>
  bins.map((bin) => ({
    said: bin.average_certainty ?? (bin.from_share + bin.to_share) / 2,
    was: bin.known > 0 && bin.right != null ? bin.right / bin.known : null,
    count: bin.known,
  }));

export function honestyFinding(bins: readonly Bin[]): string {
  const known = sum(bins.map((bin) => bin.known));
  if (!known) return "No outcome is known yet, so its certainty cannot be checked";
  const right = sum(bins.map((bin) => bin.right ?? 0));
  const said = sum(bins.map((bin) => (bin.average_certainty ?? 0) * bin.known)) / known;
  return `It was right ${formatAs("chance", right / known)} times when it said ${formatAs("chance", said)} on average, over ${count(known)} known ${known === 1 ? "outcome" : "outcomes"}`;
}
