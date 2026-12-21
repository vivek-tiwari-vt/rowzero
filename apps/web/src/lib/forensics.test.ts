import assert from "node:assert/strict";
import { test } from "node:test";
import type { LedgerQuery } from "./api/types.ts";
import { ledgerFor, parseBrief, traceRows } from "./forensics.ts";

const brief = { headline: "h", narrative_withheld: false, model: "m", verified_metrics: [], ledger: [], rejected_metrics: [], ungrounded_numbers: [] };

test("a stored report counts as a brief only with the brief's shape", () => {
  assert.equal(parseBrief(brief)?.headline, "h");
  assert.equal(parseBrief(null), null);
  assert.equal(parseBrief({ headline: "h" }), null);
  assert.equal(parseBrief({ ...brief, ledger: "x" }), null);
});

test("trace rows carry number, hash, row count and time from the ledger", () => {
  const ledger = [
    { query_hash: "aa", metric_label: "Rate", rows: [[1], [2]], elapsed_ms: 3.5 },
    { query_hash: "bb", metric_label: "Count", rows: [], elapsed_ms: 1 },
  ] as unknown as LedgerQuery[];
  assert.deepEqual(traceRows(ledger).map((r) => [r.number, r.hash, r.rows, r.elapsedMs]), [[1, "aa", 2, 3.5], [2, "bb", 0, 1]]);
  assert.equal(ledgerFor(ledger, "bb")?.metric_label, "Count");
  assert.equal(ledgerFor(ledger, "zz"), undefined);
});
