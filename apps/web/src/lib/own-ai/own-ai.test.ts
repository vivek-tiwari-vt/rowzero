import assert from "node:assert/strict";
import type { CheckResult, Estimate, GpuChoice, OwnModelOut } from "../api/types.ts";
import { compareGpu, costCaveat, costSentence, estimatedAndSpent, spentMoney, trainButton, withWays } from "./cost.ts";
import { listedAnswers, parsePasted } from "./examples.ts";
import { byAnswerFinding, costFinding, examFinding, lossFinding, problemsFinding, scoresFinding } from "./findings.ts";
import { blockedBy, licenceUse, sourceNote, visitorNote } from "./licence.ts";
import { hourPrice, shownModel, stateOf, type StateKey } from "./state.ts";
import { ownQuestion } from "./steps.ts";
import { checkSentence, fitSentence, sizeClass, sizeWords } from "./words.ts";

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
assert.equal(sizeWords(1.7e9), "1.7 billion");
assert.equal(sizeWords(360e6), "360 million");
assert.equal(sizeWords(null), "size not stated");

assert.equal(problemsFinding([]), "The clean-up found nothing wrong");
assert.equal(costFinding([{ label: "Disk", high: 0 }]), "Nothing costs money");
assert.equal(examFinding("sort", 40, 72, "better"), "It scored 72 out of 100, 32 above before (better)");
assert.match(examFinding("sort", null, 72, "nothing_live"), /no score from before/);
assert.equal(examFinding("write", null, 70, "better"), "Its answer was preferred in 70 of 100, better than before training");
assert.equal(lossFinding([[10, 0.8, null], [20, 1.1, 1.2]]), "The error rose from 0.80 to 1.10 over 20 steps");
assert.match(lossFinding([[10, 1.1, null], [20, 0.8, null]]), /fell from 1\.10 to 0\.80/);
assert.match(lossFinding([[10, 0.8, null], [20, 0.801, null]]), /stayed at 0\.80/);
assert.match(scoresFinding([{ label: "a", value: 50 }, { label: "b", value: 90 }]), /"b" scored highest, 90/);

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
assert.equal(checked("beats_start", "better", null, "caution"), "There is no score from before training to compare with.");

assert.equal(withWays({ ways: ["instructions"], rounds: 3, written_examples: 500 }, ["simple"]).written_examples, 0);
assert.equal(withWays({ ways: ["simple"], rounds: 3, written_examples: 100 }, ["simple", "instructions"]).written_examples, 100);
assert.equal(spentMoney(1.297), "$1.29");
assert.equal(estimatedAndSpent({ estimated_low_usd: 0.4, estimated_high_usd: 1.25, spent_usd: 0.61 }), "Estimated $0.40 to $1.25, it cost $0.61");
assert.equal(estimatedAndSpent({ estimated_low_usd: null, estimated_high_usd: null, spent_usd: 0 }), null);
assert.equal(visitorNote(null), "Its source states no licence.");
assert.equal(sizeClass(360e6), "Small, 360 million");
assert.deepEqual(parsePasted(`${"x".repeat(4001)} | billing`), { rows: [], bad: [], long: [1] });
assert.match(byAnswerFinding([{ label: "a", value: 50 }, { label: "b", value: 90 }]), /"a", 50/);
