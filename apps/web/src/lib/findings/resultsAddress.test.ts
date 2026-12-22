import assert from "node:assert/strict";
import { test } from "node:test";
import { choiceOfAddress } from "./results.ts";

const read = (query: string) => {
  const params = new URLSearchParams(query);
  return choiceOfAddress((name) => params.get(name), [50, 200, 0], new Set(["late"]));
};

test("takes what the page offers and drops the rest", () => {
  assert.deepEqual(read("newest=50&problem=late&status=declined"), { newest: 50, problem: "late", status: "declined" });
  assert.deepEqual(read("newest=7&problem=gone&status=toString"), { newest: 0 });
  assert.deepEqual(read(""), { newest: 0 });
});
