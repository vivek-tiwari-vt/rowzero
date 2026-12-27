import assert from "node:assert/strict";
import type { WorkflowRun, WorkflowSettings, WorkflowStep } from "../api/types.ts";
import { wordsFor } from "../labels/index.ts";
import { questionOf, readStep } from "./facts.ts";
import { findRun, graphOf, mergeRuns, resultOf, STEP_NAMES, stepAt, stepName, typedEvery, whenOf, whenText, withChange, withWhen, type StepName } from "./run.ts";

const words = wordsFor("fintech_checkout");
const names = Object.keys(STEP_NAMES) as StepName[];
const step = (name: StepName, facts: Record<string, unknown> = {}, status: WorkflowStep["status"] = "done"): WorkflowStep => ({ name, status, facts });
const clean = (lines: string[]) => {
  assert.ok(lines.length > 0 && lines.every(Boolean), lines.join("|"));
  for (const line of lines) assert.doesNotMatch(line, /undefined|NaN|null|\[object|_/);
};

const full: Partial<Record<StepName, Record<string, unknown>>> = {
  collect_rows: { example: 100, correction: 3, known_outcome: 20, exam: 40 },
  clean_rows: { kept: 100, removed: 2, flagged: 5, by_check: { exact_copy: 2, rare_problem: 5, later_check: 1 } },
  make_rows: { rows: 60, method: "pattern", told_apart: 0.61, used: false },
  train_models: { jobs: ["problem"], families: ["random_forest", "later_family"], fits: 3, done: 3, total: 3 },
  compare_models: { picked: [{ job: "problem", target: "t", family: "blend", score: 80, runner_up: "ridge", runner_up_score: 78, families: [{ family: "blend", score: 80, low: 78, high: 82, used_made_up: false }] }] },
  final_exam: { results: [{ job: "problem", target: "t", new: 80, live: 75, outcome: "better", chance_better: 0.9 }] },
  trial_run: { orders: 10, same: 8, changed: [{ decision_id: "d", before: "a", after: "b" }], right_before: 7, right_after: 9 },
  go_live: { live: [{ job: "problem", target: "t", model_id: "m", family: "blend", number: 2 }], kept: [{ job: "amount", target: "a", reason: "worse" }] },
  find_waiting: { waiting: 4, at_stake_usd: 900 },
  plan_fixes: { chosen: [{}], budget_usd: 50, cost_usd: 5, worth_usd: 80, in_order_usd: 60, left_out: 3 },
  start_fixes: { started: 1, skipped: 1, cost_usd: 5, worth_usd: 80 },
  check_parts: { parts: { api: "running", model: "down", ai: "not_connected" } },
  check_score: { score: 81.4, last_score: null, change: null },
  test_recovery: { recovery_ms: 320, zero_loss: true },
  report: { ms: 1200, summary: {} },
  gather_examples: { by_source: { typed: 20, later_source: 2 } },
  check_examples: { kept: 20, removed: 1, flagged: 2, by_check: { exact_copy: 1, later_check: 1 } },
  set_exam_aside: { learn: 14, tune: 2, exam: 4, seal: "s", by_answer: { a: 2, b: 2 } },
  write_examples: { asked: 10, written: 9, dropped: 2, by_reason: {}, disagreed: 1, used: true },
  score_before: { instructions: 61.4 },
  agree_cost: { approved_usd: 1.3, limit_usd: 1.3, lines: [{ part: "training", low_usd: 0.1, high_usd: 0.9 }] },
  train_on_gpu: { state: "running", step: 10, steps: 30, loss: [[10, 1.2, 1.3]], minutes: 7.5, spent_usd: 0.2 },
  pick_best: { picked: "simple", tune: { simple: 90, later_way: 10 }, left_out: { instructions: "No key." } },
  sit_exam: { scores: [{ way: "simple", before: null, after: 90, low: 80, high: 100, outcome: "no_exam" }, { way: "trained", before: 40, after: 70, low: 60, high: 80, outcome: "better" }] },
  referee: { outcome: "caution", checks: [{ check: "enough_rows", outcome: "caution", expected: 100, found: 4 }, { check: "later", outcome: "blocked" }] },
  open_to_users: { model_id: "m", address: "/ai/x", replayed: 20, agreed: 19 },
};

// Every step of every kind, with all its keys, none, some and unknown future ones, in every status.
for (const name of names) {
  for (const status of ["waiting", "running", "done", "skipped", "failed", "needs_you"] as const) {
    clean(readStep(step(name, {}, status), words).lines);
    clean(readStep(step(name, { brand_new_key: 1 }, status), words).lines);
    clean(readStep(step(name, full[name], status), words).lines);
    for (const key of Object.keys(full[name] ?? {})) {
      const rest = { ...full[name] };
      delete rest[key];
      clean(readStep(step(name, rest, status), words).lines);
    }
  }
}
assert.deepEqual(readStep(step("trial_run", { orders: 0, same: 0, changed: [], right_before: 0, right_after: 0 }), words).lines, ["No new orders to try it on yet."]);
assert.deepEqual(readStep(step("find_waiting", { waiting: 0, at_stake_usd: 0 }), words).lines, ["Nothing is waiting."]);
assert.deepEqual(readStep(step("check_parts", { parts: { api: "running", ai: "not_connected" } }), words).lines, ["The one connected part answered."]);
assert.equal(readStep(step("collect_rows", full.collect_rows), words).chart?.type, "split");

// A gain can be too small or too uneven to use. Only the stored decision settles it.
assert.match(readStep(step("make_rows", full.make_rows), words).lines[1], /left the extra rows out/);
assert.match(readStep(step("make_rows", { rows: 50, used: true }), words).lines[1], /learned from the extra rows/);
assert.match(readStep(step("make_rows", { rows: 50, used: null }), words).lines[1], /will decide/);
assert.match(readStep(step("make_rows", { rows: 4, told_apart: 0.5 }), words).lines[2], /not measured/);
assert.match(readStep(step("make_rows", { rows: 5, told_apart: 0.5 }), words).lines[2], /scored 50/);
const written = { written: 20, dropped: 3, disagreed: 2, by_reason: { second_ai_disagrees: 2 } };
assert.deepEqual(readStep(step("write_examples", { ...written, used: true }), words).lines, [
  "Wrote 20 examples and dropped 3 in the first checks.",
  "A second AI gave a different answer for 2 of the dropped examples.",
  "Word counting used the examples that passed the checks.",
]);
assert.match(readStep(step("write_examples", { ...written, used: false }), words).lines.at(-1)!, /Word counting left all the extra examples out/);
assert.deepEqual(readStep(step("write_examples", { written: 10 }), words).lines, ["Wrote 10 examples."]);
assert.doesNotMatch(readStep(step("write_examples", full.write_examples), words).lines.join(" "), /different answer/);

const run = (id: string, steps: WorkflowStep[], over: Partial<WorkflowRun> = {}): WorkflowRun => ({ id, kind: "clear_queue", workspace_slug: "s", trigger: "button", started_by: { kind: "guest", is_you: true }, status: "done", started_at: "2026-12-20T10:00:00Z", finished_at: "2026-12-20T10:00:02Z", trace_id: `t${id}`, steps, ...over });

const asking = run("1", [step("plan_fixes", full.plan_fixes), step("start_fixes", { started: 0, cost_usd: 5, worth_usd: 80 }, "needs_you")], { status: "needs_you" });
assert.equal(questionOf(asking, words)?.title, "Start 1 fix for $5?");
assert.equal(questionOf(run("2", []), words), null);
const models = run("3", [step("final_exam", full.final_exam), step("trial_run", { orders: 0 }), step("go_live", full.go_live, "needs_you")], { kind: "improve_models", status: "needs_you" });
const question = questionOf(models, words)!;
clean(question.lines);
assert.ok(question.lines.includes("No new orders to try it on yet."));
assert.equal(question.yes, "Put it to work");

assert.equal(resultOf(run("4", [step("start_fixes", full.start_fixes)])), "Started 1 fix for $5, expected to keep $80 safe");
assert.equal(stepAt(asking, null)?.name, "start_fixes");
assert.equal(stepAt(asking, "plan_fixes")?.name, "plan_fixes");
assert.equal(graphOf(asking, words.noun).edges.length, 1);
assert.equal(findRun([asking], "t1")?.id, "1");
// One path however long, so no line is missing where it wraps.
assert.equal(graphOf(run("9", names.slice(0, 12).map((name) => step(name))), words.noun).edges.length, 11);

// A published run keeps who started it, and never takes a finished one back.
const open = run("5", [step("find_waiting", {}, "running")], { status: "running" });
const published = { ...run("5", [step("find_waiting")]), started_by: { kind: "guest" as const, is_you: false } };
assert.equal(mergeRuns([open], { "5": published })[0].status, "done");
assert.equal(mergeRuns([open], { "5": published })[0].started_by.is_you, true);
assert.equal(mergeRuns([published], { "5": open })[0].status, "done");

const settings: WorkflowSettings = { finish_alone: true, after_corrections: 10, budget_usd: 50, made_up_per_problem: 20 };
assert.deepEqual(whenOf({ is_on: true, settings }), { when: "after_corrections", every: 10 });
assert.equal(whenOf({ is_on: false, settings }).when, "button");
const changed = withWhen(settings, "every_hours", 9999);
assert.equal(changed.settings.every_hours, 168);
assert.equal(changed.settings.after_corrections, null);
assert.equal(changed.settings.finish_alone, true);

// The later arrival wins: a copy published before the load was asked for is older than the load.
const training = (done: number) => run("6", [step("train_models", { done }, "running")], { status: "running" });
const older = training(12);
assert.equal(mergeRuns([training(30)], { "6": older }, { "6": older })[0].steps[0].facts?.done, 30);
assert.equal(mergeRuns([training(30)], { "6": training(31) }, { "6": older })[0].steps[0].facts?.done, 31);
const stale = run("5", [step("find_waiting", {}, "needs_you")], { status: "needs_you" });
assert.equal(mergeRuns([open], { "5": stale }, { "5": stale })[0].status, "running");

// Outcomes nobody knows yet are not "right on 0".
const tried = { orders: 200, same: 180, changed: [], right_before: 0, right_after: 0 };
assert.equal(readStep(step("trial_run", tried), words).lines[1], "What really happened with these orders is not known yet, so nobody can say which was right.");
assert.equal(readStep(step("trial_run", { ...tried, right_after: 7 }), words).lines[1], "Among those whose outcome is known, the new one was right on 7, the live model on 0.");

// A check that found something wrong says so first; an error ends with one full stop, added by the caller.
const health = run("7", [step("check_parts", { parts: { api: "running", model: "down" } }), step("check_score", { score: 81 }), step("test_recovery", { zero_loss: false })], { kind: "health_round" });
assert.equal(resultOf(health), "The model is not answering; something was lost in the recovery drill; the model scored 81 out of 100");
assert.equal(resultOf(run("8", [{ ...step("check_parts", {}, "failed"), error: "The server restarted." }], { status: "failed" })), "The server restarted");

// Sentences, one and many, in the business's own noun.
const patients = wordsFor("clinical_readmission");
assert.deepEqual(readStep(step("find_waiting", { waiting: 1, at_stake_usd: 0.24 }), patients).lines, ["1 patient waits, with $0.24 at stake."]);
assert.deepEqual(readStep(step("clean_rows", { kept: 9, removed: 2, flagged: 1, by_check: { exact_copy: 2, near_copy: 1 } }), words).lines.slice(2), ["2 rows were exact copies.", "1 row was a near copy."]);
assert.deepEqual(readStep(step("check_parts", { parts: {  ai: "not_connected" } }), words).lines, ["No part is connected."]);
const one = questionOf(run("10", [step("collect_rows", full.collect_rows), ...models.steps], { kind: "improve_models", status: "needs_you" }), patients)!;
assert.equal(one.yes, "Put it to work");
assert.ok(one.lines.includes("The final exam was on 40 rows no model learned from."));
assert.ok(one.lines.includes("No new patients to try it on yet."));
assert.equal(stepName("trial_run", patients.noun), "Try on past patients");

// An emptied box changes nothing, and the next change is built on the one before it.
assert.equal(typedEvery("", 10), null);
assert.equal(typedEvery("10", 10), null);
assert.equal(typedEvery("25", 10), 25);
assert.deepEqual(whenText("after_corrections", 1, words.noun), { label: "After corrections", unit: "correction" });
assert.equal(whenText("after_orders", 100, patients.noun).label, "After new patients");
const jobs = withChange([{ kind: "improve_models", is_on: true, settings, runs: 0, last_run: null }], "improve_models", withWhen(settings, "after_corrections", 25));
assert.equal(withWhen(jobs[0].settings, "after_corrections", jobs[0].settings.after_corrections!).settings.after_corrections, 25);
assert.deepEqual(readStep(step("report", { ms: 1200 }), words).lines, ["The whole run took 1.2\u00a0s of work."]);

// A training run asks in its own words; a cost question names the limit a yes agrees to.
const training_run = (name: StepName, facts: Record<string, unknown>) => run("11", [step(name, facts, "needs_you")], { kind: "train_own_ai", status: "needs_you" });
const dearer = questionOf(training_run("agree_cost", { limit_usd: 2, approved_usd: 1.3 }), words)!;
assert.equal(dearer.limit, 2);
assert.equal(dearer.yes, "Train, up to $2.00");
assert.equal(questionOf(training_run("sit_exam", { reason: "No answer.", scores: [] }), words)!.yes, "Run the exam again");
assert.equal(questionOf(training_run("open_to_users", { model_id: "m" }), words)!.yes, "Open it");
assert.equal(questionOf(training_run("train_on_gpu", { reason: "The stop switch is on." }), words)!.lines[0], "The stop switch is on.");
assert.equal(resultOf(run("12", [step("open_to_users")], { kind: "train_own_ai" })), "Finished; it is open to users");

// How many had a known outcome, and the parts that are set up but were not asked.
assert.equal(readStep(step("trial_run", { ...tried, known: 40, right_after: 38, right_before: 31 }), words).lines[1], "Where the outcome is known, the new one was right on 38 of 40, the live model on 31.");
assert.equal(readStep(step("trial_run", { ...tried, known: 0 }), words).lines[1], "What really happened with these orders is not known yet, so nobody can say which was right.");
assert.equal(readStep(step("trial_run", { ...tried, known: 3 }), words).lines[1], "Where the outcome is known, the new one was right on 0 of 3, the live model on 0.");
assert.deepEqual(readStep(step("check_parts", { parts: { api: "running" }, set_up: ["web_research", "chat"] }), words).lines, ["The one connected part answered.", "Also set up, but not asked in this round: Web research with Tavily, Team chat."]);
assert.equal(resultOf(run("9", [step("check_parts", { parts: { api: "running", ai: "not_connected", storage: "not_connected" } })], { kind: "health_round" })), "Checked");
