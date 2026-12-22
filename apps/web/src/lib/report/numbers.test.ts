import assert from "node:assert/strict";
import { test } from "node:test";
import type { VerifiedMetric } from "../api/types.ts";
import { citedNumbers, holdingFirst, numbersIn, pieces } from "./numbers.ts";

const metric = (formatted_value: string, rows: unknown[][] = []): VerifiedMetric => ({ label: "l", formatted_value, query_hash: "h", sql: "s", columns: ["c"], rows });
const found = (text: string, metrics: VerifiedMetric[], own: number[] = []) => pieces(text, metrics, own).filter((p) => p.source !== null).map((p) => [p.text, p.source]);

test("the same number twice has the same source both times", () => {
  assert.deepEqual(found("7 cards, then 7 more", [metric("7")]), [["7", 0], ["7", 0]]);
});

test("a number inside a word is not a number", () => {
  assert.deepEqual(citedNumbers("CHK-S121 on an h100 at 3.1k, ref 12:30").map((c) => c.token), []);
  assert.deepEqual(found("écart4 and 4", [metric("4")]), [["4", 0]]);
});

test("a percent and its fraction", () => {
  assert.deepEqual(found("31% went wrong", [metric("0.3125", [[0.3125]])]), [["31%", 0]]);
  assert.deepEqual(found("a share of 0.31", [metric("31%", [[0.3125]])]), [["0.31", 0]]);
});

test("money, signs, commas, and a comma that ends a clause", () => {
  assert.deepEqual(found("$1,284 lost in 3, or -$5", [metric("1284"), metric("3"), metric("5")]), [["$1,284", 0], ["3", 1], ["-$5", 2]]);
});

test("a named result wins over a row; the order's own value is not taken from a row", () => {
  assert.deepEqual(found("2", [metric("9", [[2]]), metric("2")]), [["2", 1]]);
  assert.deepEqual(found("2", [metric("9", [[2]])]), [["2", 0]]);
  assert.deepEqual(found("2", [metric("9", [[2]])], [2]), []);
});

test("the pieces put together are the text", () => {
  let seed = 11;
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const parts = ["a", " ", "1", "7", ".", ",", "%", "$", "-", "é", ":"];
  for (let run = 0; run < 500; run += 1) {
    const text = Array.from({ length: random(30) }, () => parts[random(parts.length)]).join("");
    const cut = pieces(text, [metric("1"), metric("7", [[71]])]);
    assert.equal(cut.map((p) => p.text).join(""), text);
    assert.ok(cut.every((p) => text.startsWith(p.text, p.at)));
  }
});

test("the row that holds the number comes first, the others keep their order", () => {
  const rows = [[1], [2], [0.31], [4]];
  assert.deepEqual(holdingFirst(rows, "31%"), [[0.31], [1], [2], [4]]);
  assert.deepEqual(holdingFirst(rows, "no number"), rows);
});

test("the closest result wins, in its own unit, not the first that rounds to it", () => {
  const cases: [string, string[], number][] = [
    ["1 order failed", ["0.72", "1"], 1],
    ["0 orders were refunded", ["0.31", "0"], 1],
    ["31 orders came from this card", ["31%", "31"], 1],
    ["31% of them failed", ["31", "31%"], 1],
    ["The average order is $32", ["$31.60", "$32"], 1],
    ["8 orders like it went wrong.", ["7.6%", "8"], 1],
    ["It is worth $31", ["31%", "$31.2"], 1],
  ];
  for (const [text, results, source] of cases) assert.deepEqual(found(text, results.map((value) => metric(value))).map((p) => p[1]), [source], text);
});

test("a number no result says is not given one that only looks like it", () => {
  assert.deepEqual(found("Only 1 order failed", [metric("0.72", [[0.72]])]), []);
  assert.deepEqual(found("This order tried 8 cards.", [metric("7.6%", [[0.076]])], [8]), []);
  assert.deepEqual(found("It is worth $31", [metric("31%", [[31]])]), []);
  assert.deepEqual(found("It is worth $31", [metric("31%", [[0.3125]])]), []);
  assert.deepEqual(found("This order tried 8 cards.", [metric("$8", [[8]])], [8]), []);
});

test("a number of the business's own rule is not taken from a row near it", () => {
  const rule = numbersIn(["Block orders over $500.", 0.5, { fraud: "above 50 in an hour" }]);
  const near = [metric("4", [["a", 499.8], ["b", 0.5004], ["c", 12]])];
  assert.deepEqual(found("Your rule blocks orders over $500, above your limit of 50%.", near, rule), []);
});
