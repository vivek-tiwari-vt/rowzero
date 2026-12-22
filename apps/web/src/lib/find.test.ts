import assert from "node:assert/strict";
import { test } from "node:test";
import { find } from "./find.ts";

const items = ["Home", "Needs your OK", "Orders", "Order 121", "Add your data"].map((label) => ({ label }));
const labels = (query: string) => find(items, query).map((item) => item.label);

test("every word must appear; a name that starts with the query comes first", () => {
  assert.deepEqual(labels("order"), ["Orders", "Order 121"]);
  assert.deepEqual(labels("121"), ["Order 121"]);
  assert.deepEqual(labels("your add"), ["Add your data"]);
  assert.deepEqual(labels("zzz"), []);
  assert.equal(find(items, "  ", 3).length, 3);
});
