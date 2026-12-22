import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { JobBoard, Model, WorkflowRun } from "../api/types.ts";
import { wordsFor } from "../labels/index.ts";
import { against, contestLine, builtInOf, builtInScore, candidateOf, contestRows, examLines, jobTitle, examFinding, foundRows, foundFinding, holderOf, isWorthPutting, ladderFinding, mixFinding, satLine, stepsDown, ladderRows, primaryOf, titleOf } from "./board.ts";
import { budgetSteps, money } from "./budget.ts";
import { binText, choicesOf, exampleValues, mapGroups } from "./data.ts";
import { actionName, answerName, checkName, FAMILIES, jobQuestion, modelName, ORIGIN_COLORS, originName, outcomeName, realName, within } from "./words.ts";

const words = wordsFor("fintech_checkout");

const model = (over: Partial<Model> = {}): Model => ({
  id: "a",
  job: "problem",
  target: "label",
  number: 1,
  family: "random_forest",
  uses_made_up: false,
  status: "tested",
  data_number: 1,
  training_rows: 100,
  check: { value: 80, low: 75, high: 85 },
  exam: { rows: 150, score: 87.2, simple_guess: 10, ms_per_row: 1, found_by_problem: { gift: 0.5 } },
  verdict: null,
  created_at: "2026-12-20T10:00:00Z",
  went_live_at: null,
  ...over,
});
const board = (models: Model[], live_id: string | null = null): JobBoard => ({ job: "problem", target: "label", live_id, models });
const run = (started_at: string, live: number | null): WorkflowRun =>
  ({ kind: "improve_models", started_at, steps: [{ name: "final_exam", status: "done", facts: { results: [{ job: "problem", target: "label", live }] } }] }) as unknown as WorkflowRun;

const schemas = JSON.parse(readFileSync(new URL("../api/openapi.json", import.meta.url), "utf8")).components.schemas;

test("every name the API can send has words, and an unknown one never shows itself", () => {
  const families: string[] = schemas.ModelOut.properties.family.enum;
  assert.deepEqual(Object.keys(FAMILIES).sort(), [...families].sort());
  for (const family of families) assert.ok(!modelName(family).includes("_") && !realName(family).includes("_"), family);
  for (const check of schemas.Finding.properties.check.enum) assert.notEqual(checkName(check), "Another check", check);
  for (const action of schemas.Finding.properties.action.enum) assert.notEqual(actionName(action), "Looked at", action);
  const origins: string[] = schemas.DataOut.properties.available.propertyNames.enum;
  assert.deepEqual(Object.keys(ORIGIN_COLORS).sort(), [...origins].sort());
  for (const origin of origins) assert.notEqual(originName(origin, words.noun), "From somewhere else", origin);
  for (const outcome of schemas.Verdict.properties.outcome.enum) assert.notEqual(outcomeName(outcome), "not judged against", outcome);
  assert.deepEqual(
    [modelName("x_y"), realName("x_y"), checkName("x_y"), originName("x_y", words.noun), outcomeName("x_y"), actionName("x_y")],
    ["A new kind of model", "not named yet", "Another check", "From somewhere else", "not judged against", "Looked at"],
  );
  for (const job of schemas.ModelOut.properties.job.enum) assert.ok(!jobQuestion(words, job, "ship_country").includes("_"), job);
});

test("the title carries a figure only when the API gives one", () => {
  const live = model({ status: "live", went_live_at: "2026-12-21T00:00:00Z" });
  assert.equal(titleOf(board([live], "a"), [], "nvidia", words), "A vote of many trees decides, and scores 87 out of 100.");
  assert.equal(titleOf(board([]), [], "nvidia", words), "NVIDIA's table model decides which problem an order has.");
  assert.equal(titleOf(board([]), [], "unknown", words), "The built-in model decides which problem an order has.");
  assert.match(titleOf(board([]), [run("2026-12-19T00:00:00Z", 76.4)], "stand_in", words), /^A simple stand-in .* scores 76 out of 100\.$/);
  assert.doesNotMatch(titleOf(board([model({ status: "live", exam: null })], "a"), [], "nvidia", words), /scores/);
  assert.ok(titleOf(undefined, [], "nvidia", words));
});

test("NVIDIA is named only for an engine of its own", () => {
  assert.equal(builtInOf("kumo-tabular-small-cpu"), "nvidia");
  assert.equal(builtInOf("kumo-tlp+kumo-tabular-large-cuda"), "nvidia");
  assert.equal(builtInOf("cpu-dev-fallback"), "stand_in");
  for (const engine of [null, undefined, "", "something-else"]) assert.equal(builtInOf(engine), "unknown");
});

test("every family and column makes a whole sentence", () => {
  for (const family of schemas.ModelOut.properties.family.enum as Model["family"][]) {
    assert.match(modelName(family), /^(A|NVIDIA's) [^,]+$/, family);
    assert.match(within(modelName(family)), /^(a|NVIDIA's) /, family);
  }
  assert.equal(within("US"), "US");
  const columns = { ...words.columns, q: { ...Object.values(words.columns)[0], name: "Lives alone" } };
  assert.equal(jobQuestion({ ...words, columns }, "column", "q"), "Guess “Lives alone” from the rest");
  const column: JobBoard = { job: "column", target: "account_tier", live_id: null, models: [] };
  assert.equal(jobTitle(column, [], "nvidia", words), "Guess “Customer plan” from the rest. Nothing does this job yet.");
  assert.equal(jobTitle({ ...column, job: "amount" }, [], "nvidia", words), "How much is at stake? NVIDIA's table model does it.");
});

test("a value of a column is named as the value, not as a problem", () => {
  const column = model({ job: "column", target: "account_tier" });
  assert.equal(answerName(words, column, "enterprise"), "Company");
  assert.equal(foundRows(model({ ...column, exam: { ...column.exam!, found_by_problem: { enterprise: 1 } } }), null, words)[0].name, "Company");
});

test("the exam's figures stand beside the live model's", () => {
  const exam = { ...model().exam!, false_alarms: 2 };
  const live = model({ id: "l", status: "live", exam: { ...exam, score: 70, false_alarms: 9 } });
  assert.match(examLines(model({ exam }), words, live)[0], /The live one: 70 out of 100\.$/);
  assert.equal(examLines(model({ exam }), words, live)[1], "Always naming the most common answer would score 10.");
  assert.equal(examLines(model({ exam }), words, live)[2], "False alarms: 2. The live one: 9.");
  assert.match(examLines(model({ exam }), words, null, 60)[0], /The live one: 60 /);
  assert.doesNotMatch(examLines(live, words, live).join(), /The live one/);
});

test("a budget keeps its cents and is a step of its own", () => {
  assert.deepEqual([money(0.36), money(50), money(50.41)], ["$0.36", "$50", "$50.41"]);
  const point = (budget_usd: number, worth_usd: number) => ({ budget_usd, worth_usd, fixes: 1 });
  const steps = budgetSteps({ budget_usd: 50, worth_usd: 51, chosen: [], curve: [point(0, 0), point(0, 0), point(46, 9), point(55, 51)] });
  assert.deepEqual(steps.map((s) => s.budget_usd), [0, 46, 50, 55]);
  assert.equal(steps[2].worth_usd, 51);
});

test("the map's groups come from the map", () => {
  const classes = ["legitimate", "bulk", "stolen_card"];
  const safe = ["legitimate", "bulk"];
  const by = mapGroups([{ problem: "stolen_card" }, { problem: "" }], words, classes, safe);
  assert.equal(by.isValue, false);
  assert.deepEqual(by.legend.map((item) => item.color), ["series-none", "series-1"]);
  assert.equal(by.legend[0].label, "No problem");
  const values = mapGroups([{ problem: "free" }, { problem: "pro" }, { problem: "free" }], words, classes, safe);
  assert.deepEqual([values.isValue, values.keys, values.legend.map((item) => item.label)], [true, ["free", "pro"], ["free", "pro"]]);
  assert.notEqual(values.colorOf("free"), values.colorOf("pro"));
});

test("an example always shows the value it points at", () => {
  const row = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`c${i}`, i]));
  const { shown, more } = exampleValues({ row, column: "c7", answer: null, suggestion: null });
  assert.deepEqual(shown[0], ["c7", 7]);
  assert.deepEqual([shown.length, more], [6, 3]);
});

test("the built-in score comes only from a run older than the first model that went live", () => {
  const past = model({ status: "past", went_live_at: "2026-12-20T00:00:00Z" });
  assert.equal(builtInScore(board([past]), [run("2026-12-21T00:00:00Z", 90), run("2026-12-19T00:00:00Z", 70)]), 70);
  assert.equal(builtInScore(board([past]), [run("2026-12-21T00:00:00Z", 90)]), null);
  assert.equal(builtInScore(board([past], "a"), [run("2026-12-19T00:00:00Z", 70)]), null);
  assert.equal(builtInScore(board([]), [run("2026-12-19T00:00:00Z", null)]), null);
});

test("a problem it no longer finds is said first", () => {
  const lost = model({ verdict: { outcome: "better", chance_better: 0.99, lost_problems: ["stolen_card"] } });
  assert.match(examFinding(lost, words), /^The new model no longer finds /);
  assert.equal(isWorthPutting(model({ exam: null })), false);
  assert.match(against(lost, words, false)[0], /^It no longer finds /);
  assert.equal(isWorthPutting(lost), false);
  assert.equal(isWorthPutting(model()), true);
  assert.match(examFinding(model({ verdict: { outcome: "better", chance_better: 0.94, lost_problems: [] } }), words), /better than .*94 of 100 repeats/);
  assert.match(examFinding(model({ verdict: { outcome: "worse", chance_better: 0.03, lost_problems: [] } }), words), /worse than .*only 3 of 100/);
  assert.match(examFinding(model({ verdict: { outcome: "same", chance_better: 0.5, lost_problems: [] } }), words), /about the same as/);
  assert.match(examFinding(model(), words), /no live model to compare/);
  assert.match(examFinding(model({ exam: null }), words), /has not sat/);
});

test("a job without a live model or an exam", () => {
  assert.equal(candidateOf(board([model({ exam: null }), model({ id: "b", status: "past" })]))?.id, "a");
  assert.match(against(model({ exam: null }), words, false)[0], /has not sat/);
  assert.equal(candidateOf(board([model(), model({ id: "b", created_at: "2026-12-21T00:00:00Z" })]))?.id, "b");
  assert.deepEqual(foundRows(model(), null, words).map((r) => [r.before, r.after]), [[null, 0.5]]);
  assert.equal(holderOf({ ...board([]), job: "column" }, [], "nvidia").name, null);
  assert.match(ladderFinding([]), /No model/);
  const many = Array.from({ length: 6 }, (_, i) => model({ id: `m${i}`, number: i, check: { value: 90 - i, low: 1, high: 99 } }));
  assert.deepEqual(ladderRows(board(many, "m5"), 3).map((r) => r.id), ["m0", "m1", "m5"]);
});

test("one amber button, and none when there is nothing to do", () => {
  const at = { view: "job" as const, hasQuestion: false, isRunning: false, canGoLive: true };
  assert.equal(primaryOf(at), "live");
  assert.equal(primaryOf({ ...at, hasQuestion: true }), "question");
  assert.equal(primaryOf({ ...at, isRunning: true }), null);
  assert.equal(primaryOf({ ...at, view: "budget" }), "start");
  assert.equal(primaryOf({ ...at, view: "data" }), "make");
});

test("a model made before the live one took over is not offered again", () => {
  const live = model({ id: "c", status: "live", went_live_at: "2026-12-21T00:00:00Z" });
  assert.equal(candidateOf(board([live, model()], "c")), null);
  assert.equal(candidateOf(board([live, model({ created_at: "2026-12-22T00:00:00Z" })], "c"))?.id, "a");
  assert.match(examFinding(live, words), /^The model at work scored 87 /);
});

test("chart findings with nothing, one row and ties", () => {
  const row = (name: string, after: number | null) => ({ id: name, label: name, name, before: null, after });
  assert.match(foundFinding([]), /No answer/);
  assert.equal(foundFinding([row("Fraud", 0.4)]), "It finds 40 in 100 of fraud");
  assert.match(foundFinding([row("Fraud", 0.4), row("Abuse", 0.4)]), /in 100 of each/);
  assert.equal(foundFinding([row("Fraud", 0.9), row("Abuse", 0.2), row("Other", null)]), "Found least often: abuse, 20 in 100");
  assert.match(mixFinding([], []), /No exam rows/);
  assert.match(mixFinding([[3]], ["A"]), /No mix-ups/);
  assert.equal(mixFinding([[3, 1], [1, 3]], ["A", "B"]), "Most often mixed up: A taken for B, 1 time");
  assert.equal(satLine(board([])), null);
  assert.match(satLine(board([model()]))!, /^1 model of this job has sat/);
});

test("an NVIDIA model going live says which other one steps down", () => {
  const other = model({ id: "b", job: "amount", family: "nvidia_tabular", status: "live", data_number: 1 });
  const boards: JobBoard[] = [{ job: "amount", target: "hours", live_id: "b", models: [other] }];
  assert.equal(stepsDown(model({ family: "nvidia_tabular", data_number: 2 }), boards).length, 1);
  assert.equal(stepsDown(model({ family: "nvidia_tabular", data_number: 1 }), boards).length, 0);
  assert.equal(stepsDown(model({ data_number: 2 }), boards).length, 0);
});

test("a true or false field offers only what a model has learned", () => {
  const offered = (values: string[], own: unknown) => [...choicesOf(values, own).values()];
  assert.deepEqual(offered(["False", "True"], true), [true, false]);
  assert.deepEqual(offered(["False", "True"], null), [true, false, null]);
  assert.deepEqual(offered(["free", "pro"], null), ["free", "pro", null]);
  assert.equal(choicesOf(["free"], null).get("null"), null);
});

test("the newest contest shows everyone who took part, and a run without them is passed over", () => {
  const contest = (started_at: string, families?: unknown[]) =>
    ({ kind: "improve_models", started_at, steps: [{ name: "compare_models", status: "done", facts: { picked: [{ job: "problem", target: "label", family: "blend", families }] } }] }) as unknown as WorkflowRun;
  const entry = (family: string, score: number) => ({ family, score, low: score - 2, high: score + 2, used_made_up: family === "blend" });
  const runs = [contest("2026-12-19T00:00:00Z", [entry("ridge", 60)]), contest("2026-12-20T00:00:00Z", [entry("blend", 90), entry("boosted_trees", 88), { family: "broken" }]), contest("2026-12-21T00:00:00Z")];
  const rows = contestRows(board([]), runs);
  assert.deepEqual(rows.map((r) => [r.id, r.isPicked]), [["blend", true], ["boosted_trees", false]]);
  assert.match(rows[0].note ?? "", /with made-up rows$/);
  assert.equal(ladderFinding(rows), "The best model is 2 points ahead in the checks");
  assert.deepEqual(contestRows({ ...board([]), target: "other" }, runs), []);
});

test("a range cut by a machine is said in round figures with its unit", () => {
  assert.equal(binText(words, "devices", "8.25 to 11.875"), "8.3 to 12");
  assert.equal(binText(words, "cart_total_usd", "120.55 to 1e+03"), "$121 to $1,000");
  assert.equal(binText(words, "sku_category", "physical_goods"), "Delivered goods");
  assert.equal(binText(words, "sku_category", ""), "Not recorded");
});

test("the contest promises no exam for the job that cannot have one", () => {
  assert.match(contestLine("problem"), /final exam\.$/);
  assert.doesNotMatch(contestLine("new_kind"), /exam/);
});
