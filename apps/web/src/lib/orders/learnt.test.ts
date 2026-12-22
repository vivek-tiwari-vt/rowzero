import assert from "node:assert/strict";
import { test } from "node:test";
import { learnt } from "./learnt.ts";

const scores = { f1_before: 0.614, f1_after: 0.7, validation_rows: 40 };

test("a model at work learns at the next training, so no score is shown", () => {
  assert.equal(learnt({ ...scores, applies: "next_run" }), "Saved as an example. It counts from the next training.");
});

test("says when the score was not measured", () => {
  assert.equal(learnt({ ...scores, f1_after: null }), "Saved as an example. The score was not measured.");
});

test("shows the score before and after, on the rows it tries itself out on", () => {
  assert.equal(learnt(scores), "Saved as an example. Score out of 100 on the rows it tries itself out on: 61 before, 70 after, over 40 checks.");
});
