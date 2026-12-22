import assert from "node:assert/strict";
import { test } from "node:test";
import { find, findGroups } from "./find.ts";

const items = ["Home", "Needs your OK", "Orders", "Order 121", "Add your data"].map((label) => ({ label }));
const labels = (query: string) => find(items, query).map((item) => item.label);

test("every word must appear; a name that starts with the query comes first", () => {
  assert.deepEqual(labels("order"), ["Orders", "Order 121"]);
  assert.deepEqual(labels("121"), ["Order 121"]);
  assert.deepEqual(labels("your add"), ["Add your data"]);
  assert.deepEqual(labels("zzz"), []);
  assert.equal(find(items, "  ", 3).length, 3);
});

test("groups keep their order, narrow by themselves and drop when empty", () => {
  const all = [{ label: "Sign in", group: "Actions" }, { label: "Orders", group: "Pages" }, { label: "Order 1", group: "Orders" }];
  const found = findGroups(all, "order", ["Pages", "Orders", "Actions"]);
  assert.deepEqual(found.map((f) => [f.group, f.items.map((item) => item.label)]), [["Pages", ["Orders"]], ["Orders", ["Order 1"]]]);
  assert.deepEqual(findGroups(all, "", ["Actions"], 1)[0]?.items.length, 1);
});
