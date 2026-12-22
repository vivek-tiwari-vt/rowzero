import assert from "node:assert/strict";
import type { AutomationCreate, Condition } from "../api/types.ts";
import { wordsFor } from "../labels/index.ts";
import { effectWords, changedBy } from "./preview.ts";
import { choicesFor, examplesFor, moved, numberBox, operatorsFor, ruleSentence, startCondition, type Column } from "./rules.ts";

const words = wordsFor("fintech_checkout");
const columns: Column[] = [
  { name: "item_category", kind: "categorical", values: ["voucher"] },
  { name: "distance_km", kind: "numeric", values: [] },
  { name: "note", kind: "free_text", values: [] },
  { name: "order_id", kind: "id", values: [] },
  { name: "outcome", kind: "categorical", values: ["a"] },
];
const choices = choicesFor(words, ["stolen_card", "legitimate"], columns, ["outcome", null]);

// Only what the API takes can be chosen.
assert.deepEqual(choices.map((c) => c.key), ["problem", "at_stake_usd", "fix_cost_usd", "worth_usd", "certainty", "unusual_score", "column:item_category", "column:distance_km"]);
for (const choice of choices) {
  assert.deepEqual(operatorsFor(choice.kind), choice.kind === "number" ? ["over", "under"] : ["is", "is_not"]);
  const condition = startCondition(choice);
  // A number column of the business's own starts empty; the rest start with a figure.
  assert.equal(typeof condition.value, choice.kind === "number" && choice.field !== "column" ? "number" : "string");
  assert.equal(condition.column !== null, choice.field === "column");
}

// The sentence of every field, operator and outcome of the contract.
const table: [Condition, string][] = [
  [{ field: "at_stake_usd", op: "over", value: 500 }, "the amount at stake is over $500"],
  [{ field: "fix_cost_usd", op: "under", value: 2.5 }, "the cost of the fix is under $2.50"],
  [{ field: "worth_usd", op: "over", value: 40 }, "what the fix is worth is over $40"],
  [{ field: "certainty", op: "under", value: 0.85 }, "the certainty is under 85 in 100"],
  [{ field: "unusual_score", op: "over", value: 0.9 }, "how unusual it looks is over 90 in 100"],
];
for (const outcome of ["start_fix", "ask_person", "note_only"] as const) {
  const does = { start_fix: "start the fix", ask_person: "ask a person", note_only: "only note it" }[outcome];
  for (const [condition, said] of table) assert.equal(ruleSentence(words, { conditions: [condition], outcome }), `When ${said}, ${does}.`);
}
for (const op of ["is", "is_not"] as const) {
  const said = ruleSentence(words, { conditions: [{ field: "problem", op, value: "stolen_card" }, { field: "column", column: "item_category", op, value: "voucher" }], outcome: "ask_person" });
  assert.match(said, op === "is" ? /^When the problem is “[^_”]+” and “[^_”]+” is “[^_”]+”, ask a person\.$/ : / is not .+ is not /);
}

const examples = examplesFor(choices, ["legitimate"]);
assert.equal(examples.length, 2);
assert.equal(examples[0].conditions[0].value, "stolen_card");
assert.equal(examplesFor(choicesFor(words, [], [], []), []).length, 2);

// Every column, value and problem of every business reads with its own capitals, set apart from the sentence.
for (const slug of ["fintech_checkout", "clinical_readmission", "cnc_yield_guard", "nebius_gpu_finops", "saas_churn_guard", "supply_chain_tariff"]) {
  const own = wordsFor(slug);
  for (const [column, { name }] of Object.entries(own.columns)) {
    assert.ok(ruleSentence(own, { conditions: [{ field: "column", column, op: "over", value: 5 }], outcome: "ask_person" }).startsWith(`When “${name}” is over `));
    for (const [value, label] of Object.entries(own.values[column] ?? {})) {
      assert.equal(ruleSentence(own, { conditions: [{ field: "column", column, op: "is", value }], outcome: "ask_person" }), `When “${name}” is “${label}”, ask a person.`);
    }
  }
  for (const [value, { name }] of Object.entries(own.problems)) {
    assert.equal(ruleSentence(own, { conditions: [{ field: "problem", op: "is", value }], outcome: "ask_person" }), `When the problem is “${name}”, ask a person.`);
  }
}

// A business's own number column is asked for with its unit; only a share is stored from 0 to 1.
const own: [string, string, Column, number, string][] = [
  ["saas_churn_guard", "%", { name: "active_seat_ratio", kind: "numeric" }, 0.8, "“Paid seats in use” is under 80%"],
  ["saas_churn_guard", "%", { name: "api_5xx_rate_pct", kind: "numeric" }, 80, "“Requests that fail” is under 80%"],
  ["nebius_gpu_finops", "hours", { name: "deadline_slack_hrs", kind: "numeric" }, 80, "“Spare time” is under 3.3\u00a0days"],
];
for (const [slug, after, column, stored, said] of own) {
  const business = wordsFor(slug);
  const choice = choicesFor(business, [], [column], []).at(-1)!;
  const box = numberBox(choice.field, choice.unit);
  assert.equal(box.after, after);
  assert.equal(80 / box.scale, stored);
  assert.equal(ruleSentence(business, { conditions: [{ ...startCondition(choice), op: "under", value: stored }], outcome: "ask_person" }), `When ${said}, ask a person.`);
}
assert.deepEqual(numberBox("certainty"), { before: null, after: "in 100", scale: 100 });
assert.equal(numberBox("at_stake_usd").before, "$");

// Reordering keeps every id exactly once.
let seed = 7;
const random = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
for (let run = 0; run < 200; run += 1) {
  const ids = Array.from({ length: 1 + random(8) }, (_, i) => `r${i}`);
  const id = ids[random(ids.length)];
  const next = moved(ids, id, random(21) - 10);
  assert.deepEqual([...next].sort(), [...ids].sort());
  assert.deepEqual(next.filter((x) => x !== id), ids.filter((x) => x !== id));
}
assert.deepEqual(moved(["a", "b", "c"], "c", -1), ["a", "c", "b"]);
assert.deepEqual(moved(["a", "b"], "a", -1), ["a", "b"]);
assert.deepEqual(moved(["a", "b"], "z", 1), ["a", "b"]);

const preview = { orders: 20, matched: 9, before: { start_fix: 1, ask_person: 19, note_only: 0 }, after: { start_fix: 10, ask_person: 10, note_only: 0 }, started_cost_usd: 1, started_worth_usd: 2, example_ids: [] };
assert.equal(changedBy(preview), 9);
assert.equal(effectWords(preview, "start_fix" satisfies AutomationCreate["outcome"], words.noun), "9 more orders like these would start by themselves.");
assert.equal(effectWords({ ...preview, after: preview.before, matched: 0 }, "start_fix", words.noun), "No past order fits this rule.");
assert.equal(effectWords({ ...preview, after: { start_fix: 2, ask_person: 18, note_only: 0 } }, "start_fix", wordsFor("clinical_readmission").noun), "1 more patient like this would start by itself.");
