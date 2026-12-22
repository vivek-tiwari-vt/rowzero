/** What a step found, as sentences and at most one small chart. Unknown keys are ignored, missing ones say nothing. */
import type { Part, WorkflowRun, WorkflowStep } from "../api/types.ts";
import { PART_NAMES } from "../activity.ts";
import { appInfo } from "../apps/apps.ts";
import type { Datum, LadderRow, SlopeRow } from "../charts.ts";
import { formatAs, integer, ms } from "../format.ts";
import { stepTime } from "../layout/timeline.ts";
import { columnName, problemOf, type IndustryWords } from "../labels/index.ts";
import { capital } from "../labels/text.ts";
import { modelName, within } from "../models/words.ts";
import { money as cents } from "../own-ai/cost.ts";
import { OWN_READERS, ownQuestion } from "../own-ai/steps.ts";
import { stepName, type StepName } from "./run.ts";

export type StepChart =
  | { type: "split"; finding: string; parts: { label: string; value: number }[] }
  | { type: "ladder"; finding: string; rows: LadderRow[] }
  | { type: "slope"; finding: string; rows: SlopeRow[] }
  | { type: "bars"; finding: string; rows: Datum[] };

export interface Link {
  id: string;
  label: string;
}

export interface Reading {
  lines: string[];
  chart?: StepChart;
  links?: Link[];
}

type Facts = Record<string, unknown>;
type Item = Record<string, unknown>;

const num = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);
const items = (value: unknown): Item[] => (Array.isArray(value) ? value.filter((v): v is Item => typeof v === "object" && v !== null) : []);
const count = (n: number, one: string, many = `${one}s`) => `${integer(n)} ${n === 1 ? one : many}`;
const money = (value: number) => formatAs("usd", value);
const score = (value: number) => `${Math.round(value)} out of 100`;

const family = (key: unknown) => within(modelName(String(key)));

export function jobWords(words: IndustryWords, job: unknown, target: unknown): string {
  if (job === "problem") return "Which problem it is";
  if (job === "amount") return "How much it will be";
  if (job === "new_kind") return "Spotting something new";
  return columnName(words, String(target ?? ""));
}

/** What a check found, after "1 row" and after "2 rows". */
const CHECKS: Record<string, [string, string]> = {
  exact_copy: ["was an exact copy", "were exact copies"],
  near_copy: ["was a near copy", "were near copies"],
  missing_answer: ["had no answer", "had no answer"],
  also_in_exam: ["was also in the exam", "were also in the exam"],
  far_out_number: ["had a number far outside the rest", "had a number far outside the rest"],
  doubtful_answer: ["had a doubtful answer", "had a doubtful answer"],
  rare_problem: ["was of a rare problem", "were of a rare problem"],
};

export const KEPT_WORDS: Record<string, string> = {
  worse: "the new one is worse",
  loses_problems: "the new one would miss a problem the live model finds",
  nothing_live: "there is no live model to compare it with",
  no_exam: "it sat no exam",
};

const VERDICT: Record<string, string> = { better: "better", same: "about the same", worse: "worse", nothing_live: "nothing to compare with", no_exam: "no exam" };

const READERS: Partial<Record<StepName, (facts: Facts, words: IndustryWords) => Reading>> = {
  ...OWN_READERS,
  collect_rows: (f, words) => {
    const parts = (
      [
        ["Examples", f.example],
        ["Corrections", f.correction],
        [`${capital(words.noun.many)} with a known outcome`, f.known_outcome],
      ] as const
    ).flatMap(([label, value]) => (num(value) === null ? [] : [{ label, value: num(value)! }]));
    const total = parts.reduce((sum, p) => sum + p.value, 0);
    const exam = num(f.exam);
    return {
      lines: parts.length ? [total ? `Found ${count(total, "row")} to learn from.` : "Found no row to learn from.", ...(exam === null ? [] : [`${count(exam, "row is", "rows are")} kept back for the final exam.`])] : [],
      chart: total ? { type: "split", finding: `${count(total, "row")} to learn from, by where they came from`, parts } : undefined,
    };
  },
  clean_rows: (f) => {
    const kept = num(f.kept);
    if (kept === null) return { lines: [] };
    const removed = num(f.removed) ?? 0;
    const flagged = num(f.flagged) ?? 0;
    const found = Object.entries((f.by_check ?? {}) as Record<string, unknown>).flatMap(([check, rows]) => (num(rows) && CHECKS[check] ? [`${count(num(rows)!, "row")} ${CHECKS[check][num(rows) === 1 ? 0 : 1]}.`] : []));
    return { lines: [`Kept ${count(kept, "row")}.`, removed || flagged ? `Removed ${integer(removed)} and marked ${integer(flagged)} to look at.` : "Nothing was wrong with them.", ...found] };
  },
  make_rows: (f) => {
    const rows = num(f.rows);
    if (rows === null) return { lines: [] };
    if (!rows) return { lines: ["Made up no row."] };
    const used = f.used === true ? "They raised the score, so they are used." : f.used === false ? "They did not raise the score, so they are left out." : "Whether they help is known after learning.";
    const apart = num(f.told_apart);
    return { lines: [`Made up ${count(rows, "row")} like the real ones.`, used, ...(apart === null ? [] : [`A model trying to tell them from real rows scored ${apart <= 1 ? Math.round(apart * 100) : Math.round(apart)} out of 100; 50 is a guess.`])] };
  },
  train_models: (f) => {
    const done = num(f.done);
    const total = num(f.total);
    const families = Array.isArray(f.families) ? f.families.map(family) : [];
    return {
      lines: [
        ...(done === null || !total ? [] : [done < total ? `Learning: ${integer(done)} of ${integer(total)} rounds done.` : `Finished ${count(total, "round")} of learning.`]),
        ...(families.length ? [`Tried ${families.join(", ")}.`] : []),
      ],
    };
  },
  compare_models: (f, words) => {
    const picked = items(f.picked);
    const rows = picked.flatMap((p) => {
      const job = jobWords(words, p.job, p.target);
      const row = (name: unknown, value: unknown, isPicked: boolean): LadderRow[] =>
        num(value) === null ? [] : [{ id: `${p.job} ${p.target} ${name}`, label: `${job}: ${family(name)}`, value: num(value)!, low: num(value)!, high: num(value)!, isPicked }];
      return [...row(p.family, p.score, true), ...row(p.runner_up, p.runner_up_score, false)];
    });
    return {
      lines: picked.map((p) => `${jobWords(words, p.job, p.target)}: ${family(p.family)} did best${num(p.score) === null ? "" : `, ${score(num(p.score)!)} in the checks`}.`),
      chart: rows.length ? { type: "ladder", finding: "The best and the next best in the checks", rows } : undefined,
    };
  },
  final_exam: (f, words) => {
    const results = items(f.results);
    const rows = results.map((r): SlopeRow => ({ id: `${r.job} ${r.target}`, label: jobWords(words, r.job, r.target), before: num(r.live), after: num(r.new) }));
    return {
      lines: results.map((r) => `${jobWords(words, r.job, r.target)}: ${num(r.new) === null ? "no exam" : `the new one scored ${score(num(r.new)!)}`}${num(r.live) === null ? "" : `, the live model ${Math.round(num(r.live)!)}`}; ${VERDICT[String(r.outcome)] ?? "not judged"}.`),
      chart: rows.some((r) => r.before !== null || r.after !== null) ? { type: "slope", finding: "The live model against the new one, out of 100", rows } : undefined,
    };
  },
  trial_run: (f, words) => {
    const orders = num(f.orders);
    if (orders === null) return { lines: [] };
    const { one, many } = words.noun;
    if (!orders) return { lines: [`No new ${many} to try it on yet.`] };
    const after = num(f.right_after) ?? 0;
    const before = num(f.right_before) ?? 0;
    const changed = items(f.changed);
    // Older runs did not count them.
    const known = num(f.known);
    return {
      lines: [
        `Tried on ${count(orders, one, many)} it had not learned from: ${integer(num(f.same) ?? 0)} answered the same.`,
        // The API counts one with no known outcome as not right, so two zeros say nothing about either model.
        (known ?? (after || before))
          ? known === null
            ? `Among those whose outcome is known, the new one was right on ${integer(after)}, the live model on ${integer(before)}.`
            : `Where the outcome is known, the new one was right on ${integer(after)} of ${integer(known)}, the live model on ${integer(before)}.`
          : `What really happened with these ${many} is not known yet, so nobody can say which was right.`,
      ],
      links: changed.slice(0, 5).map((c) => ({
        id: String(c.decision_id),
        label: `${problemOf(words, String(c.before)).short} became ${problemOf(words, String(c.after)).short.toLowerCase()}`,
      })),
    };
  },
  go_live: (f, words) => {
    const live = items(f.live);
    const kept = items(f.kept);
    if (!Array.isArray(f.live)) return { lines: [] };
    return {
      lines: [
        ...(live.length ? live.map((m) => `${jobWords(words, m.job, m.target)}: ${family(m.family)}.`) : ["No new model to put to work."]),
        ...kept.map((m) => `${jobWords(words, m.job, m.target)} stays as it is: ${KEPT_WORDS[String(m.reason)] ?? "not offered"}.`),
      ],
    };
  },
  find_waiting: (f, words) => {
    const waiting = num(f.waiting);
    if (waiting === null) return { lines: [] };
    return { lines: [waiting ? `${count(waiting, `${words.noun.one} waits`, `${words.noun.many} wait`)}, with ${money(num(f.at_stake_usd) ?? 0)} at stake.` : "Nothing is waiting."] };
  },
  plan_fixes: (f, words) => {
    if (!Array.isArray(f.chosen)) return { lines: [] };
    const chosen = f.chosen.length;
    if (!chosen) return { lines: ["No fix is worth its cost within the budget."] };
    const cost = num(f.cost_usd) ?? 0;
    const worth = num(f.worth_usd) ?? 0;
    const inOrder = num(f.in_order_usd);
    return {
      lines: [
        `Chose ${count(chosen, "fix", "fixes")} for ${money(cost)} of the ${money(num(f.budget_usd) ?? 0)} budget, expected to keep ${money(worth)} safe.`,
        ...(inOrder === null ? [] : [`Taking ${words.noun.many} as they came would keep ${money(inOrder)} safe.`]),
        ...(num(f.left_out) ? [`${count(num(f.left_out)!, `${words.noun.one} is`, `${words.noun.many} are`)} left for you.`] : []),
      ],
      chart: {
        type: "bars",
        finding: `${money(cost)} is expected to keep ${money(worth)} safe`,
        rows: [
          { id: "cost", label: "Cost", value: cost, color: "series-2" },
          { id: "worth", label: "Kept safe", value: worth, color: "series-1" },
        ],
      },
    };
  },
  start_fixes: (f) => {
    const started = num(f.started);
    if (started === null) return { lines: [] };
    const skipped = num(f.skipped) ?? 0;
    return {
      lines: [
        started ? `Started ${count(started, "fix", "fixes")} for ${money(num(f.cost_usd) ?? 0)}, expected to keep ${money(num(f.worth_usd) ?? 0)} safe.` : "Started no fix yet.",
        ...(skipped ? [`${count(skipped, "fix was", "fixes were")} left out: already answered, or over the ceiling.`] : []),
      ],
    };
  },
  check_parts: (f) => {
    const parts = Object.entries((f.parts ?? {}) as Record<string, Part["state"]>);
    if (!parts.length) return { lines: [] };
    const bad = parts.filter(([, state]) => state === "slow" || state === "down");
    const running = parts.filter(([, state]) => state === "running").length;
    const answered = running > 1 ? `All ${integer(running)} connected parts answered.` : running ? "The one connected part answered." : "No part is connected.";
    const lines = bad.length ? bad.map(([part, state]) => `${PART_NAMES[part] ?? "A part"} is ${state === "slow" ? "slow" : "not answering"}.`) : [answered];
    const setUp = Array.isArray(f.set_up) ? f.set_up.map((app) => appInfo(String(app)).name) : [];
    return { lines: setUp.length ? [...lines, `Also set up, but not asked in this round: ${setUp.join(", ")}.`] : lines };
  },
  check_score: (f) => {
    const now = num(f.score);
    if (now === null) return { lines: ["score" in f ? "There were no checking rows to score on." : ""].filter(Boolean) };
    const last = num(f.last_score);
    return { lines: [`The live model scored ${score(now)}.`, last === null ? "There is no earlier score to compare with." : `Last time it scored ${Math.round(last)}.`] };
  },
  test_recovery: (f) => {
    const time = num(f.recovery_ms);
    if (time === null) return { lines: [] };
    return { lines: [`Recovered from a lost machine in ${ms(time)}.`, f.zero_loss === false ? "Something was lost on the way." : "Nothing was lost."] };
  },
  report: (f) => {
    const took = num(f.ms);
    if (took === null) return { lines: [] };
    // A step column keeps milliseconds up to 10 s; a sentence says seconds from one.
    const said = took >= 1000 && took < 10_000 ? `${formatAs("decimal", Math.round(took / 100) / 10)}\u00a0s` : stepTime(took, took);
    const spent = num(f.spent_usd);
    return { lines: [`The whole run took ${said} of work.`, ...(spent === null ? [] : [`It cost ${cents(spent)}.`])] };
  },
};

export function readStep(step: WorkflowStep, words: IndustryWords): Reading {
  const facts = (step.facts ?? {}) as Facts;
  const read = Object.keys(facts).length ? READERS[step.name]?.(facts, words) : undefined;
  const lines = read?.lines ?? [];
  if (step.error) return { ...read, lines: [step.error, ...lines] };
  if (lines.length) return { ...read, lines };
  const name = stepName(step.name, words.noun);
  const said: Record<WorkflowStep["status"], string> = {
    waiting: `“${name}” has not started yet.`,
    running: "Working on it.",
    needs_you: "Waits for your answer.",
    skipped: "Skipped.",
    failed: "It stopped with an error.",
    done: "Done.",
  };
  return { lines: [said[step.status]] };
}

export interface Question {
  title: string;
  lines: string[];
  yes: string;
  /** The new spending limit a yes names, when the question is about money. */
  limit?: number;
}

/** Everything needed to answer a run that needs a person, from the whole run. */
export function questionOf(run: WorkflowRun, words: IndustryWords): Question | null {
  const step = run.steps.find((s) => s.status === "needs_you");
  if (run.status !== "needs_you" || !step) return null;
  const facts = (name: StepName) => (run.steps.find((s) => s.name === name)?.facts ?? {}) as Facts;
  const asked = (step.facts ?? {}) as Facts;
  if (run.kind === "train_own_ai") return ownQuestion(step.name, asked, run);
  if (step.name === "start_fixes") {
    const plan = facts("plan_fixes");
    const chosen = Array.isArray(plan.chosen) ? plan.chosen.length : 0;
    const started = num(asked.started) ?? 0;
    const title = started ? "Start the rest of the planned fixes?" : `Start ${count(chosen, "fix", "fixes")} for ${money(num(asked.cost_usd) ?? 0)}?`;
    return { title, lines: [...(started ? [`${count(started, "fix is", "fixes are")} already started.`] : []), ...readStep({ ...step, name: "plan_fixes", facts: plan, status: "done" }, words).lines], yes: "Start them" };
  }
  if (step.name === "go_live") {
    const exam = items(facts("final_exam").results);
    const offered = items(asked.live).map((m) => {
      const result = exam.find((r) => r.job === m.job && r.target === m.target);
      const fresh = num(result?.new);
      const live = num(result?.live);
      const marks = fresh === null ? "it sat no exam" : `final exam ${score(fresh)}${live === null ? ", with no live model to compare" : `, the live model ${Math.round(live)} (${VERDICT[String(result?.outcome)] ?? "not judged"})`}`;
      return `${jobWords(words, m.job, m.target)}: ${family(m.family)}, ${marks}.`;
    });
    const rows = num(facts("collect_rows").exam);
    const sat = rows && exam.some((r) => num(r.new) !== null) ? [`The final exam was on ${count(rows, "row")} no model learned from.`] : [];
    const kept = items(asked.kept).map((m) => `${jobWords(words, m.job, m.target)} stays as it is: ${KEPT_WORDS[String(m.reason)] ?? "not offered"}.`);
    return {
      title: `Put ${count(offered.length, "new model")} to work?`,
      lines: [...offered, ...sat, ...readStep({ ...step, name: "trial_run", facts: facts("trial_run"), status: "done" }, words).lines, ...kept],
      yes: offered.length === 1 ? "Put it to work" : "Put them to work",
    };
  }
  return { title: `${stepName(step.name, words.noun)}: go on?`, lines: readStep(step, words).lines, yes: "Go on" };
}
