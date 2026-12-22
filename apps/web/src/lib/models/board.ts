/** What a job board says: who does the job, what stands to replace it, and the sentences about both. */
import type { JobBoard, Model, WorkflowRun } from "../api/types.ts";
import { aNoun } from "../automations/limit.ts";
import type { LadderRow, SlopeRow } from "../charts.ts";
import { formatAs, integer, usd, utcMs } from "../format.ts";
import { engineState } from "../engine.ts";
import type { IndustryWords } from "../labels/index.ts";
import { answerName, jobQuestion, modelName, outcomeName, realName, within } from "./words.ts";

export const boardKey = (board: Pick<JobBoard, "job" | "target">): string => `${board.job}:${board.target}`;

export const liveOf = (board: JobBoard): Model | null => board.models.find((model) => model.id === board.live_id) ?? null;

/** The newest model that was checked and waits to be put to work: one made before the live one took over is old news. */
export function candidateOf(board: JobBoard): Model | null {
  const since = liveOf(board)?.went_live_at;
  const waiting = board.models.filter((model) => model.status === "tested" && (!since || utcMs(model.created_at) > utcMs(since)));
  return waiting.sort((a, b) => utcMs(b.created_at) - utcMs(a.created_at))[0] ?? null;
}

/**
 * The exam score of the built-in model, which has no row of its own: what a run held a new model against before
 * anything else ever went live for this job. Null when no run says.
 */
export function builtInScore(board: JobBoard, runs: readonly WorkflowRun[]): number | null {
  if (board.live_id) return null;
  const first = Math.min(...board.models.flatMap((model) => (model.went_live_at ? [utcMs(model.went_live_at)] : [])));
  for (const run of [...runs].sort((a, b) => utcMs(b.started_at) - utcMs(a.started_at))) {
    if (run.kind !== "improve_models" || utcMs(run.started_at) >= first) continue;
    const results = run.steps.find((step) => step.name === "final_exam")?.facts?.results;
    if (!Array.isArray(results)) continue;
    const mine = (results as { job?: unknown; target?: unknown; live?: unknown }[]).find((r) => r.job === board.job && r.target === board.target);
    if (typeof mine?.live === "number") return mine.live;
  }
  return null;
}

/** The model behind the built-in way, as far as `/health` says: a worker that is down or unknown names none. */
export type BuiltIn = "nvidia" | "stand_in" | "unknown";

export function builtInOf(engineUsed: string | null | undefined): BuiltIn {
  if (engineUsed === "cpu-dev-fallback") return "stand_in";
  return engineUsed && engineState(engineUsed).dot.startsWith("nvidia") ? "nvidia" : "unknown";
}

export const builtInName = (builtIn: BuiltIn): string => (builtIn === "unknown" ? "The built-in model" : modelName(builtIn === "nvidia" ? "nvidia_tabular" : "stand_in"));

/** Only the problem and the amount have a built-in model behind them. */
export const isAnswering = (job: string): boolean => job === "problem" || job === "amount";

export interface Holder {
  /** Null when nothing does the job. */
  name: string | null;
  /** "Since 21 Dec" needs a date; null for the built-in model, which was always there. */
  since: string | null;
  score: number | null;
}

export function holderOf(board: JobBoard, runs: readonly WorkflowRun[], builtIn: BuiltIn): Holder {
  const live = liveOf(board);
  if (live) return { name: modelName(live.family), since: live.went_live_at, score: live.exam?.score ?? null };
  const name = isAnswering(board.job) ? builtInName(builtIn) : board.job === "new_kind" ? "The built-in check" : null;
  return { name, since: null, score: builtInScore(board, runs) };
}


/** With a score it is short enough to stand on one line beside the page's switch. */
export function titleOf(problem: JobBoard | undefined, runs: readonly WorkflowRun[], builtIn: BuiltIn, words: IndustryWords): string {
  if (!problem) return "Make its models better from your own data.";
  const { name, score } = holderOf(problem, runs, builtIn);
  return score === null ? `${name} decides which problem ${aNoun(words.noun.one)} has.` : `${name} decides, and scores ${Math.round(score)} out of 100.`;
}

/** The title of one opened job: its question, who does it and how well. */
export function jobTitle(board: JobBoard, runs: readonly WorkflowRun[], builtIn: BuiltIn, words: IndustryWords): string {
  const question = jobQuestion(words, board.job, board.target);
  const { name, score } = holderOf(board, runs, builtIn);
  return `${question}${question.endsWith("?") ? "" : "."} ${!name ? "Nothing does this job yet." : score === null ? `${name} does it.` : `${name} scores ${Math.round(score)} out of 100.`}`;
}

/** Under "The contest": one job has no exam to go on to. */
export const contestLine = (job: string): string =>
  `Several kinds of model learn from the same rows, and the best one ${job === "new_kind" ? "is kept" : "goes on to the final exam"}.`;

/** Said where the exam would stand. */
export const noExamLine = (job: string): string =>
  job === "new_kind"
    ? "No exam is possible for this job: no row says it is of a kind nobody has seen. The checks hide one problem at a time instead."
    : "No model of this job has sat an exam yet.";

export function ladderRows(board: JobBoard, most = Infinity): LadderRow[] {
  const sorted = [...board.models].sort((a, b) => b.check.value - a.check.value);
  const shown = sorted.slice(0, most);
  const live = liveOf(board);
  // A short ladder still shows the one at work.
  if (live && !shown.includes(live) && shown.length) shown[shown.length - 1] = live;
  return shown.map((model) => ({
    id: model.id,
    label: `${modelName(model.family)}, no. ${model.number}`,
    value: model.check.value,
    low: model.check.low,
    high: model.check.high,
    isLive: model.id === board.live_id,
    note: `${realName(model.family)}${model.uses_made_up ? ", with made-up rows" : ""}`,
  }));
}

/** Everyone who took part in the newest contest for this job, best first. Empty when no run says. */
export function contestRows(board: JobBoard, runs: readonly WorkflowRun[]): LadderRow[] {
  type Entry = { family?: unknown; score?: unknown; low?: unknown; high?: unknown; used_made_up?: unknown };
  for (const run of [...runs].sort((a, b) => utcMs(b.started_at) - utcMs(a.started_at))) {
    const picked = run.steps.find((step) => step.name === "compare_models")?.facts?.picked;
    if (run.kind !== "improve_models" || !Array.isArray(picked)) continue;
    const mine = (picked as { job?: unknown; target?: unknown; family?: unknown; families?: Entry[] }[]).find((p) => p.job === board.job && p.target === board.target);
    const rows = (mine?.families ?? []).flatMap((entry): LadderRow[] => {
      const { family, score, low, high } = entry;
      if (typeof family !== "string" || typeof score !== "number" || typeof low !== "number" || typeof high !== "number") return [];
      return [{ id: family, label: modelName(family), value: score, low, high, isPicked: family === mine?.family, note: `${realName(family)}${entry.used_made_up ? ", with made-up rows" : ""}` }];
    });
    if (rows.length) return rows;
  }
  return [];
}

export function ladderFinding(rows: readonly LadderRow[]): string {
  const [best, next] = rows;
  if (!best) return "No model has been made for this job yet";
  if (!next) return `One model so far, at ${Math.round(best.value)} out of 100 in the checks`;
  const [a, b] = [Math.round(best.value), Math.round(next.value)];
  return a === b ? `The two best are level at ${a} out of 100 in the checks` : `The best model is ${a - b} ${a - b === 1 ? "point" : "points"} ahead in the checks`;
}

export function sureness(verdict: NonNullable<Model["verdict"]>): string {
  const times = Math.round(verdict.chance_better * 100);
  return verdict.outcome === "worse" && times < 50 ? `better in only ${times} of 100 repeats` : `better in ${times} of 100 repeats`;
}

function listed(names: readonly string[]): string {
  return names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

const lostNames = (model: Model, words: IndustryWords) => listed((model.verdict?.lost_problems ?? []).map((key) => within(answerName(words, model, key))));

/** A problem it used to find and now misses is said before anything else. */
export function examFinding(model: Model, words: IndustryWords): string {
  const { verdict, exam } = model;
  if (model.status === "live") {
    if (verdict?.lost_problems.length) return `The model at work does not find ${lostNames(model, words)}, which the one before it did`;
    return exam ? `The model at work scored ${Math.round(exam.score)} out of 100 in its exam` : "The model at work has not sat the final exam";
  }
  if (verdict?.lost_problems.length) return `The new model no longer finds ${lostNames(model, words)}, which the live model did`;
  if (!exam) return "This model has not sat the final exam";
  if (!verdict) return `The new model scores ${Math.round(exam.score)} out of 100, with no live model to compare`;
  return `The new model is ${outcomeName(verdict.outcome)} the one it was tested against: ${sureness(verdict)}`;
}

/** How many of each problem were found, as shares of 1. A side without an exam is null, never 0. */
export function foundRows(model: Model, live: Model | null, words: IndustryWords): SlopeRow[] {
  const now = model.exam?.found_by_problem ?? {};
  const before = live?.exam?.found_by_problem ?? {};
  return [...new Set([...Object.keys(now), ...Object.keys(before)])].map((key) => ({
    id: key,
    label: model.job === "problem" ? (words.problems[key]?.short ?? answerName(words, model, key)) : answerName(words, model, key),
    name: answerName(words, model, key),
    before: before[key] ?? null,
    after: now[key] ?? null,
  }));
}

export function foundFinding(rows: readonly SlopeRow[]): string {
  const known = rows.filter((row): row is SlopeRow & { after: number } => row.after !== null).sort((a, b) => a.after - b.after);
  if (!known.length) return "No answer has an exam figure yet";
  const [low, high] = [Math.round(known[0].after * 100), Math.round(known.at(-1)!.after * 100)];
  const least = within(known[0].name ?? known[0].label);
  if (known.length === 1) return `It finds ${low} in 100 of ${least}`;
  if (low === high) return `It finds ${low} in 100 of each`;
  return `Found least often: ${least}, ${low} in 100`;
}

/** `counts[really][said]`; the strongest cell off the diagonal, the first of equals. */
export function mixFinding(counts: readonly (readonly number[])[], names: readonly string[]): string {
  let worst = { times: 0, really: 0, said: 0 };
  counts.forEach((row, really) => row.forEach((times, said) => {
    if (really !== said && times > worst.times) worst = { times, really, said };
  }));
  if (!counts.length) return "No exam rows to compare";
  if (!worst.times) return "No mix-ups: every exam row was named right";
  return `Most often mixed up: ${names[worst.really]} taken for ${names[worst.said]}, ${worst.times} ${worst.times === 1 ? "time" : "times"}`;
}

/** How many of this job's models have sat the exam, and what that does to its worth. */
export function satLine(board: JobBoard): string | null {
  const sat = board.models.filter((model) => model.exam).length;
  if (!sat) return null;
  return `${sat === 1 ? "1 model of this job has" : `${sat} models of this job have`} sat this exam. The more that do, the less a win on it means.`;
}

/** The two that read their rows afresh each time (`READERS` of apps/api). */
const READERS: readonly string[] = ["nvidia_tabular", "stand_in"];

/** They read one set of rows: putting one live sends one of another data version, live for the other job, back. */
export function stepsDown(model: Model, boards: readonly JobBoard[]): string[] {
  if (!READERS.includes(model.family) || !isAnswering(model.job)) return [];
  return boards.flatMap((board) => {
    const other = liveOf(board);
    if (!other || board.job === model.job || !isAnswering(board.job) || !READERS.includes(other.family) || other.data_number === model.data_number) return [];
    return [`${modelName(other.family)}, no. ${other.number}, stops doing the ${board.job === "amount" ? "amount" : "problem"} job and the built-in model takes it back: both read one set of rows.`];
  });
}

/**
 * The figures of the exam that are one number each, held against the live model's. `builtIn` is the built-in model's
 * overall score, for when it is the one at work.
 */
export function examLines(model: Model, words: IndustryWords, live: Model | null = null, builtIn: number | null = null): string[] {
  const exam = model.exam;
  if (!exam) return [];
  const now = live && live.id !== model.id ? live.exam : null;
  const against = now?.score ?? (model.status === "live" ? null : builtIn);
  const beside = (text: string | null) => (text === null ? "" : ` The live one: ${text}.`);
  const amount = (value: number) => (words.columns[model.target]?.unit === "usd" ? usd(value, 2) : formatAs("decimal", value));
  const points = (share: number) => `${Math.round(share * 100)} points`;
  const lines = [`Scored ${Math.round(exam.score)} out of 100 on ${integer(exam.rows)} rows that no model learned from or was picked on.${beside(against === null ? null : `${Math.round(against)} out of 100`)}`];
  // Of an amount the usual one always scores 0, by how the score is made: that would say nothing.
  if (exam.average_miss == null) lines.push(`Always naming the most common answer would score ${Math.round(exam.simple_guess)}.`);
  if (exam.average_miss != null) lines.push(`On average it misses by ${amount(exam.average_miss)}.${beside(now?.average_miss == null ? null : amount(now.average_miss))}`);
  if (exam.false_alarms != null) lines.push(`False alarms: ${integer(exam.false_alarms)}.${beside(now?.false_alarms == null ? null : integer(now.false_alarms))}`);
  if (exam.honesty_gap != null) lines.push(`When it says how sure it is, it is off by ${points(exam.honesty_gap)} on average.${beside(now?.honesty_gap == null ? null : points(now.honesty_gap))}`);
  return lines;
}

/** An exam result that speaks for the change; a worse model stays offered, but not as the thing to do next. */
export const isWorthPutting = (model: Model): boolean => model.exam !== null && model.verdict?.outcome !== "worse" && !model.verdict?.lost_problems.length;

/** What speaks against putting it to work, said before the click. */
export function against(model: Model, words: IndustryWords, isStopped: boolean): string[] {
  const lines: string[] = [];
  if (model.verdict?.lost_problems.length) lines.push(`It no longer finds ${lostNames(model, words)}.`);
  if (model.verdict?.outcome === "worse") lines.push("It did worse in the final exam.");
  if (model.verdict?.outcome === "same") lines.push("The exam could not tell it apart from the one it was tested against.");
  if (!model.exam) lines.push("It has not sat the final exam.");
  if (isStopped) lines.push(`Everything is stopped: it takes over when ${words.noun.many} are checked again.`);
  return lines;
}

/** The one amber button of the view; null when there is nothing to do. */
export function primaryOf(at: { view: "models" | "job" | "data" | "budget"; hasQuestion: boolean; isRunning: boolean; canGoLive: boolean }): "question" | "live" | "make" | "start" | null {
  if (at.hasQuestion) return "question";
  if (at.isRunning) return null;
  if (at.view === "budget") return "start";
  return at.view === "job" && at.canGoLive ? "live" : "make";
}
