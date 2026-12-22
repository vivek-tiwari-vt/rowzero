import assert from "node:assert/strict";
import { test } from "node:test";
import { failedDraft, startDraft, type Base } from "./draft.ts";

const kept: Base = { title: "Where the money is", question: "Which cost most?", program: "root = Screen([])", source: null };

test("a change that fails gives the finished screen back whole, however far it got", () => {
  for (const lines of ["", "root = Screen([a])"]) {
    assert.deepEqual(failedDraft("Add fixes", lines, kept), { ...kept, change: null, isWhole: true, isWriting: false });
  }
  assert.equal(failedDraft("Again", "", { ...kept, isWhole: false }).isWhole, false);
});

test("a new screen that fails keeps its lines and is not offered to keep", () => {
  const draft = failedDraft("What costs most?", "root = Screen([a])");
  assert.equal(draft.program, "root = Screen([a])");
  assert.equal(draft.isWhole, false);
});

test("a change keeps the screen's own title and question", () => {
  const draft = startDraft("Add fixes", kept);
  assert.deepEqual([draft.title, draft.question, draft.change], [kept.title, kept.question, "Add fixes"]);
});
