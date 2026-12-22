import assert from "node:assert/strict";
import { test } from "node:test";
import { wordsFor } from "../labels/index.ts";
import { tableOf } from "./table.ts";

const words = wordsFor("fintech_checkout");
const metric = (columns: string[], rows: unknown[][]) => ({ label: "l", formatted_value: "1", query_hash: "h", sql: "s", columns, rows });

test("figure columns are right-aligned with equal decimals, and the pressed number is marked", () => {
  const table = tableOf(words, metric(["external_row_id", "n"], [["a", 0.5], ["b", 0.3125], ["c", null]]), "31%");
  assert.deepEqual(table.columns.map((column) => column.align), ["left", "right"]);
  assert.deepEqual(table.rows.map((row) => row.map((cell) => cell.text)), [["b", "0.31"], ["a", "0.50"], ["c", "Not recorded"]]);
  assert.deepEqual(table.rows.map((row) => row.map((cell) => cell.isIt)), [[false, true], [false, false], [false, false]]);
});

test("two columns of one name keep their own keys, and only six rows are shown", () => {
  const table = tableOf(words, metric(["count_star()", "count_star()"], Array.from({ length: 9 }, () => [1, 1])), "1");
  assert.equal(new Set(table.columns.map((column) => column.key)).size, 2);
  assert.deepEqual([table.rows.length, table.total], [6, 9]);
});
