import assert from "node:assert/strict";
import type { CheckResult, Estimate, GpuChoice, OwnModelOut } from "../api/types.ts";
import { compareGpu, dailyFinding, isUsedUp, costCaveat, costSentence, estimatedAndSpent, spentMoney, trainButton, wayPrice, withWays } from "./cost.ts";
import { listedAnswers, parsePasted } from "./examples.ts";
import { byAnswerFinding, learnedBy, costFinding, examplesLine, examFinding, lossFinding, problemsFinding, scoresFinding, sizeCostFinding, guessLines, learnedLine, storyHeight, storyRows } from "./findings.ts";
import { blockedBy, licenceUse, sourceNote, visitorNote } from "./licence.ts";
import { hourPrice, shownModel, stateOf, type StateKey } from "./state.ts";
import { chosenLines, ownQuestion } from "./steps.ts";
import { checkSentence, checkTitle, fitSentence, shownAnswers, sizeClass, sizeWords, waysLine } from "./words.ts";

// Every state has a sentence, a next step and at most one main button.
const model = (status: OwnModelOut["status"], outcome: "passed" | "blocked" = "passed") => ({ id: "m", status, referee: { outcome } }) as unknown as OwnModelOut;
const own = { is_ready_made: false, kind: "sort" as "sort" | "write", examples: 0, models: [] as OwnModelOut[], live_id: null as string | null, awake: "always" as const, credits: [] as { title: string; address: string; licence: string | null }[] };
const table: [StateKey, Parameters<typeof stateOf>[0], Parameters<typeof stateOf>[1], string | null][] = [
  ["ready_open", { ...own, is_ready_made: true, live_id: "m" }, { status: "done" }, "copy"],
  ["ready_closed", { ...own, is_ready_made: true, examples: 300 }, null, "copy"],
  ["forbidden", { ...own, examples: 20, models: [model("tested")], credits: [{ title: "d", address: "a", licence: "cc-by-nc-4.0" }] }, { status: "done" }, "train"],
  ["few", own, null, "add"],
  ["few", { ...own, examples: 9 }, null, "add"],
  ["enough", { ...own, examples: 10 }, null, "train"],
  ["enough", { ...own, examples: 10 }, { status: "stopped" }, "train"],
  ["training", { ...own, examples: 20 }, { status: "running" }, null],
  ["asking", { ...own, examples: 20 }, { status: "needs_you" }, "answer"],
  ["tested", { ...own, examples: 20, models: [model("tested")] }, { status: "done" }, "open"],
  ["blocked", { ...own, examples: 20, models: [model("blocked", "blocked")] }, { status: "done" }, "train"],
  ["failed", { ...own, examples: 20, models: [model("failed")] }, { status: "failed" }, "train"],
  ["open", { ...own, live_id: "m", models: [model("live")] }, { status: "done" }, null],
  ["asleep", { ...own, live_id: "m", awake: "asleep" as never }, null, "wake"],
  ["waking", { ...own, live_id: "m", awake: "waking" as never }, null, null],
];
for (const [key, input, run, main] of table) {
  const state = stateOf(input, run);
  assert.equal(state.key, key);
  assert.equal(state.main, main, key);
  assert.ok(state.sentence.endsWith(".") && state.next.endsWith(".") && state.label, key);
}

const estimate = (over: Partial<Estimate>): Estimate => ({ low_usd: 0.4, high_usd: 1.25, limit_usd: 1.3, can_rent: true, chosen: {} as GpuChoice, speed_basis: "worked_out", ...over }) as Estimate;
assert.equal(costSentence(estimate({}), true), "Between $0.40 and $1.25, and never more than $1.30 by your approval");
assert.match(costSentence(estimate({ low_usd: 1.25 }), true), /^About \$1\.25/);
assert.equal(costSentence(null, true), "The cost is not known yet");
assert.match(costSentence(estimate({ chosen: null }), true), /not known/);
const free = estimate({ low_usd: 0, high_usd: 0, limit_usd: 0, can_rent: false, chosen: null });
assert.match(costSentence(free, false), /\$0\.00/);
assert.deepEqual(trainButton(free, ["simple"], null), { label: "Train it, for $0.00", why: null });
assert.deepEqual(trainButton(estimate({}), ["trained"], null), { label: "Train it, up to $1.30", why: null });
assert.equal(trainButton(estimate({ can_rent: false }), ["trained"], "Sign in to rent a graphics card.").why, "Sign in to rent a graphics card.");
assert.deepEqual(trainButton(estimate({ can_rent: false }), ["trained", "simple"], "x").switchTo, ["simple"]);
assert.ok(trainButton(null, ["simple"], null).why);
assert.equal(costCaveat(false, free), null);
assert.match(costCaveat(false, estimate({}))!, /not yet run on Nebius/);
assert.equal(costCaveat(true, estimate({ speed_basis: "measured" })), null);
const gpu = (high_usd: number, high_minutes: number) => ({ high_usd, high_minutes }) as GpuChoice;
assert.equal(compareGpu(gpu(2, 10), gpu(1, 40)), "$1.00 more, about 30 min faster");
assert.equal(compareGpu(gpu(1, 40), gpu(1, 40)), "Same cost, about as fast");

// Licences that forbid use.
assert.equal(licenceUse("cc-by-nc-4.0"), "not_for_business");
assert.equal(licenceUse("Apache-2.0"), "open");
assert.equal(licenceUse("cc-by-4.0"), "read_first");
assert.equal(licenceUse(null), "read_first");
assert.match(sourceNote("cc-by-nc-sa-4.0"), /cannot be opened/);
assert.match(sourceNote(null), /No licence/);
const credit = (licence: string | null) => ({ title: "d", address: "a", licence });
assert.equal(blockedBy([credit("mit"), credit("cc-by-nc-4.0")])?.licence, "cc-by-nc-4.0");
assert.equal(blockedBy([credit("mit"), credit(null)]), undefined);

assert.deepEqual(parsePasted("Where is my card? | card\n\nbad line\na | b | c\nx\ty\n | z"), {
  rows: [{ question: "Where is my card?", answer: "card" }, { question: "a | b", answer: "c" }, { question: "x", answer: "y" }],
  bad: [3, 6],
  long: [],
});
assert.deepEqual(listedAnswers(" a \nb\n\na"), ["a", "b"]);

assert.equal(fitSentence({ fit: "cannot", reasons: ["too_large"] }), "Cannot be trained here: it is too large for one graphics card.");
assert.equal(sizeWords(1.7e9), "1.7\u00a0billion");
assert.equal(sizeWords(360e6), "360\u00a0million");
assert.equal(sizeWords(null), "size not stated");

assert.equal(problemsFinding([]), "The clean-up found nothing wrong");
assert.equal(costFinding([{ label: "Disk", high: 0 }]), "Nothing costs money");
assert.equal(examFinding("sort", 40, 72, "better"), "It scored 72 out of 100, up from 40 before training");
assert.equal(examFinding("sort", null, 72, "nothing_live"), "It scored 72 out of 100");
assert.equal(examFinding("sort", 61, 97, "same"), "It scored 97 out of 100, up from 61 before training (too close to tell)");
assert.equal(examFinding("sort", 80, 70, "worse"), "It scored 70 out of 100, down from 80 before training");
assert.equal(examFinding("write", null, 70, "better"), "Its answer was preferred in 70 of 100, better than before training");
assert.equal(lossFinding([[10, 0.8, null], [20, 1.1, 1.2]]), "The error rose from 0.80 to 1.10 over 20 steps");
assert.match(lossFinding([[10, 1.1, null], [20, 0.8, null]]), /fell from 1\.10 to 0\.80/);
assert.match(lossFinding([[10, 0.8, null], [20, 0.801, null]]), /stayed at 0\.80/);
assert.match(scoresFinding([{ label: "a", value: 50 }, { label: "b", value: 90 }]), /“b” scored highest, 90/);

// A ready-made writing job names the missing key only when it is missing.
const closed = { ...own, kind: "write" as const, is_ready_made: true };
assert.match(stateOf(closed, null, false).sentence, /Token Factory key, which is not connected/);
assert.doesNotMatch(stateOf(closed, null, true).sentence, /key/);
assert.doesNotMatch(stateOf({ ...closed, kind: "sort" }, null, false).sentence, /key/);

// Which model is shown and offered when several ways were trained: not merely the last made.
const made = (id: string, way: OwnModelOut["way"], outcome: "passed" | "blocked" = "passed", status: OwnModelOut["status"] = outcome === "blocked" ? "blocked" : "tested") =>
  ({ id, way, status, referee: { outcome }, exam: {} }) as unknown as OwnModelOut;
const ran = (...steps: [string, Record<string, unknown>][]) => ({ steps: steps.map(([name, facts]) => ({ name, facts })) }) as unknown as Parameters<typeof hourPrice>[0] & object;
const two = [made("trained", "trained"), made("simple", "simple")];
assert.equal(shownModel({ models: two, live_id: null }, ran(["pick_best", { picked: "trained" }]))?.id, "trained");
assert.equal(shownModel({ models: two, live_id: null }, ran(["open_to_users", { model_id: "trained" }]))?.id, "trained");
assert.equal(shownModel({ models: two, live_id: "simple" }, ran(["pick_best", { picked: "trained" }]))?.id, "simple");
assert.equal(shownModel({ models: [made("trained", "trained"), made("simple", "simple", "blocked")], live_id: null }, null)?.id, "trained");
assert.equal(shownModel({ models: [made("x", "simple", "blocked")], live_id: null }, null)?.id, "x");
assert.match(stateOf({ ...own, live_id: "old", models: [made("old", "simple", "passed", "live"), made("new", "simple")] }, null).sentence, /newer tested version/);

// The hourly price is that of the card this model was trained on, or none.
const rented = ran(["agree_cost", { open_per_hour_usd: 4.51 }], ["train_on_gpu", { model_id: "t" }]);
assert.equal(hourPrice(rented, "t"), 4.51);
assert.equal(hourPrice(rented, "other"), null);
assert.equal(ownQuestion("open_to_users", { model_id: "t" }, rented)?.yes, "Open it, about $4.51 an hour");
assert.equal(ownQuestion("open_to_users", { model_id: "s" }, rented)?.yes, "Open it");

const checked = (check: CheckResult["check"], expected: CheckResult["expected"], found: CheckResult["found"], outcome: CheckResult["outcome"] = "passed") => checkSentence({ check, expected, found, outcome }, 4);
assert.doesNotMatch(checked("same_exam", "3fa9".repeat(16), "3fa9".repeat(16)), /3fa9/);
assert.equal(checked("not_seen", 0, 0), "0 of 4 exam questions were among the examples.");
assert.equal(checked("enough_rows", 100, 4, "caution"), "4 exam questions; 100 are needed for a firm score.");
assert.match(checked("enough_rows", 30, 12, "caution"), /^The rarest answer has 12/);
assert.equal(checked("beats_start", "better", null, "caution"), "Nothing was asked before training, so there is nothing to compare with. That is no fault of the model.");

assert.equal(withWays({ ways: ["instructions"], rounds: 3, written_examples: 500 }, ["simple"]).written_examples, 0);
assert.equal(withWays({ ways: ["simple"], rounds: 3, written_examples: 100 }, ["simple", "instructions"]).written_examples, 100);
const mixed = withWays({ ways: ["simple"], rounds: 3, written_examples: 100 }, ["simple", "trained"]);
assert.equal(withWays(mixed, ["simple"]).written_examples, 100);
assert.equal(withWays(mixed, ["trained"]).written_examples, 0);
assert.equal(withWays(mixed, ["instructions"]).written_examples, 0);
assert.equal(withWays(withWays(mixed, ["trained"]), ["simple", "trained"]).written_examples, 0);
assert.equal(spentMoney(1.297), "$1.29");
assert.equal(estimatedAndSpent({ estimated_low_usd: 0.4, estimated_high_usd: 1.25, spent_usd: 0.61 }), "Estimated $0.40 to $1.25, it cost $0.61");
assert.equal(estimatedAndSpent({ estimated_low_usd: null, estimated_high_usd: null, spent_usd: 0 }), null);
assert.equal(visitorNote(null), "Its source states no licence.");
assert.equal(sizeClass(360e6), "Small, 360\u00a0million");
assert.deepEqual(parsePasted(`${"x".repeat(4001)} | billing`), { rows: [], bad: [], long: [1] });
assert.match(byAnswerFinding([{ label: "a", value: 50 }, { label: "b", value: 90 }]), /“a”, 50/);
assert.equal(byAnswerFinding([{ label: "a", value: 100 }, { label: "b", value: 100 }]), "2 answers scored 100 out of 100");
assert.match(byAnswerFinding([{ label: "a", value: 50 }, { label: "b", value: 50.2 }, { label: "c", value: 90 }]), /2 answers share/);

assert.equal(waysLine(["simple"], null), "Word counting.");
assert.equal(waysLine(["simple", "trained"], null), "Word counting, and a model of your own (not chosen yet).");
assert.equal(waysLine(["trained"], "a/b"), "A model of your own (from a/b).");
assert.equal(waysLine(["simple", "instructions", "trained"], "a/b"), "Word counting, written instructions, and a model of your own (from a/b).");

const priced = (weights: number | null, low: number, high: number) => ({ weights, low, high });
assert.equal(sizeCostFinding([]), "What training would cost from each model");
assert.equal(sizeCostFinding([priced(4e9, 1, 2), priced(null, 9, 9)]), "What training would cost from each model");
assert.equal(sizeCostFinding([priced(4e9, 0.3, 0.9), priced(3e8, 0.16, 0.56)]), "The largest costs about $0.24 more to train than the smallest");
assert.equal(sizeCostFinding([priced(3e8, 1, 2), priced(4e9, 1, 2)]), "The largest and the smallest cost about the same to train");
assert.match(sizeCostFinding([priced(3e8, 2, 2), priced(4e9, 1, 1)]), /\$1\.00 less/);
// The largest without a price, or unread, is never passed over for the next one.
const unpriced = { weights: 8e9, low: null, high: null };
assert.equal(sizeCostFinding([priced(3e8, 1, 2), priced(4e9, 3, 4), unpriced]), "What training would cost from each model");
assert.equal(sizeCostFinding([priced(3e8, 1, 2), priced(4e9, 3, 4), priced(null, 5, 6)]), "What training would cost from each model");

// A guess line only when every score on the chart has the same one.
assert.deepEqual(guessLines([{ guess_score: null }]), []);
assert.deepEqual(guessLines([{ guess_score: 25 }, { guess_score: 25 }]), [{ value: 25, label: "guessing" }]);
assert.deepEqual(guessLines([{ guess_score: 25 }, { guess_score: 50 }]), []);
assert.equal(learnedLine({}), "");
assert.deepEqual(learnedBy({ a: 210, b: 150 }, { learned_from: 360 }), { a: 210, b: 150 });
assert.deepEqual(learnedBy({ a: 210, b: 150 }, { learned_from: 10 }), {});
assert.deepEqual(learnedBy(undefined, { learned_from: 10 }), {});
assert.equal(learnedLine({ a: 210, b: 210 }), "It learned each answer from 210 examples.");
assert.equal(learnedLine({ a: 210, b: 150 }), "It learned each answer from 150 to 210 examples.");

assert.equal(wayPrice("simple", null, null), "Free");
assert.equal(wayPrice("trained", null, null), "Price shown when you choose a model");
assert.equal(wayPrice("trained", estimate({}), "a/b"), "$0.40 to $1.25");
assert.equal(wayPrice("trained", estimate({ chosen: null }), "a/b"), "No card here holds this model");
assert.equal(wayPrice("instructions", estimate({ low_usd: 0.01, high_usd: 0.04 }), null), "A few cents");
assert.equal(wayPrice("instructions", estimate({}), null), "$0.40 to $1.25");
assert.equal(wayPrice("instructions", null, null), "Working out the price…");
assert.equal(wayPrice("instructions", null, null, true), "The price could not be read");

// A run that is on is described from its own steps, never from the form.
const unknown = "Chosen when this training started.";
assert.deepEqual(chosenLines(ran(["agree_cost", {}])), { model: unknown, cost: unknown });
const asking = chosenLines(ran(["agree_cost", { base: "a/b", approved_usd: 0.8, limit_usd: 1.3 }]));
assert.equal(asking.model, "With a model of your own, from a/b.");
assert.equal(asking.cost, "It could now cost up to $1.30; you agreed to $0.80.");
assert.equal(chosenLines(ran(["agree_cost", { base: "a/b", approved_usd: 1.3, limit_usd: 1.3 }])).cost, "You agreed to at most $1.30.");
assert.equal(chosenLines(ran(["agree_cost", { approved_usd: 1.3 }], ["train_on_gpu", { spent_usd: 0.44 }])).cost, "It has cost $0.44 of the $1.30 you agreed to.");

const names = Array.from({ length: 12 }, (_, i) => `a${i}`);
for (const given of [null, "not listed", ...names]) {
  const shown = shownAnswers(names, given);
  assert.equal(shown.length, 8);
  if (given !== null && names.includes(given)) assert.ok(shown.includes(given), given);
}

const exam = { after: 97, low: 93, high: 99, before: 61 as number | null };
assert.deepEqual(storyRows(exam, { guess_score: 17 }, true).map((row) => [row.id, row.value]), [["guessing", 17], ["before", 61], ["after", 97]]);
assert.deepEqual(storyRows({ ...exam, before: null }, { guess_score: null }, false).map((row) => row.label), ["Its score"]);
assert.equal(storyHeight(2, 6), 96);
assert.equal(storyHeight(2, 40), 128);
assert.equal(storyHeight(3, 40), 85);
assert.equal(storyHeight(3, 2), 40);
assert.equal(storyHeight(2, 0), undefined);

assert.equal(examplesLine(1000, true, [{ label: "", value: 600 }, { label: "", value: 200 }, { label: "", value: 200 }]), "1,000 examples: 600 to learn from, 200 to try out on, and 200 for the final exam.");
assert.equal(examplesLine(40, false, [{ label: "Past orders", value: 40 }]), "40 examples.");
assert.equal(examplesLine(1050, true, [{ label: "", value: 600 }, { label: "", value: 200 }, { label: "", value: 200 }]), "1,050 examples.");

const daily = (used: number, limit: number) => ({ name: "Asking your own AIs", used, limit });
assert.ok(!isUsedUp(daily(0, 0)), "a limit of nothing is switched off, not used up");
assert.ok(isUsedUp(daily(2, 2)) && isUsedUp(daily(1.999, 2)) && !isUsedUp(daily(1.9, 2)));
assert.equal(dailyFinding([daily(1, 2)]), "No daily limit is used up today");
assert.equal(dailyFinding([daily(2, 2), { ...daily(1, 1), name: "Comparisons" }]), "Today's limit is used up: Asking your own AIs and Comparisons");

const beats = (found: string | null) => ({ check: "beats_start" as const, outcome: "caution" as const, expected: "better", found });
assert.equal(checkTitle(beats(null)), "No score from before training");
assert.equal(checkTitle(beats("same")), "It is better than before training");
assert.equal(checkSentence({ check: "beats_guess", outcome: "passed", expected: 17.5, found: 91.234 }, 40), "The low end of its range is 91.23. Always giving the most common answer scores 17.5.");
