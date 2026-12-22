import assert from "node:assert/strict";
import { test } from "node:test";
import { unusualLevel } from "./unusual.ts";

test("five levels that never go down as the score rises, the last from the threshold on", () => {
  for (const threshold of [0.3, 0.7, 1]) {
    let last = 1;
    for (let score = 0; score <= 1.2; score += 0.01) {
      const level = unusualLevel(score, threshold);
      assert.ok(level >= last && level <= 5);
      assert.equal(level === 5, score >= threshold);
      last = level;
    }
  }
  assert.equal(unusualLevel(NaN, 0.5), 1);
  assert.equal(unusualLevel(0.4, 0), 1);
});
