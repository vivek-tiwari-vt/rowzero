import assert from "node:assert/strict";
import { test } from "node:test";
import type { ExamAnswer } from "../api/types.ts";
import { answerWords, canCompare, examAnswersFinding, isChanged } from "./exam.ts";

let seed = 11;
const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;

const row = (before: string | null, after: string, right = "a"): ExamAnswer => ({
  question: "q",
  right_answer: right,
  before,
  after,
  is_right_before: before === null ? null : before === right,
  is_right_after: after === right,
  vote: null,
});

test("the finding counts the whole exam, whatever order it comes in", () => {
  for (let run = 0; run < 200; run++) {
    const rows = Array.from({ length: 1 + random(30) }, () => row("abc"[random(3)], "abc"[random(3)]));
    const changed = rows.filter(isChanged);
    const better = changed.filter((one) => one.after === "a").length;
    const all = examAnswersFinding(rows);
    assert.equal(examAnswersFinding([...rows].reverse()), all);
    if (changed.length) assert.equal(all, `Training changed ${changed.length} of ${rows.length} answers, ${better} for the better`);
    else assert.equal(all, `Training changed none of ${rows.length} answers`);
  }
});

test("nothing asked before training is not a change", () => {
  assert.equal(isChanged(row(null, "a")), false);
  assert.equal(examAnswersFinding([]), "The answers of this exam were not kept");
});

test("a writing job is better where the second AI preferred the new answer", () => {
  const written = { ...row("x", "y", "z"), is_right_before: null, is_right_after: null, vote: "new" as const };
  assert.equal(examAnswersFinding([written]), "Training changed 1 of 1 answers, 1 for the better");
});

/** An answer that was asked for and is not on the list arrives as null, marked wrong. */
const offBefore = { ...row(null, "a"), is_right_before: false };

test("an answer off the list was asked: it is wrong, changed, and compared", () => {
  assert.equal(isChanged(offBefore), true);
  assert.equal(canCompare([offBefore]), true);
  assert.equal(examAnswersFinding([offBefore]), "Training changed 1 of 1 answers, 1 for the better");
  assert.equal(isChanged({ ...row("a", "a"), after: null, is_right_after: false }), true);
  assert.equal(isChanged({ ...offBefore, after: null }), false);
  assert.equal(answerWords(null, false), "Not on the list");
  assert.equal(answerWords(null, null), "Not asked");
  assert.equal(answerWords("refund", true), "refund");
});

test("with nothing from before training the finding says what it got right", () => {
  for (let run = 0; run < 200; run++) {
    const rows = Array.from({ length: 1 + random(240) }, () => row(null, "abc"[random(3)]));
    const right = rows.filter((one) => one.after === "a").length;
    assert.equal(examAnswersFinding(rows), `It got ${right} of ${rows.length} right`);
  }
  // Wrong answers first, as the server is to send them.
  const exam = Array.from({ length: 198 }, (_, index) => row(null, index < 3 ? "b" : "a"));
  assert.equal(examAnswersFinding(exam), "It got 195 of 198 right");
  const written = { ...row(null, "y"), is_right_after: null };
  assert.equal(examAnswersFinding([written]), "It answered 1 of 1 question");
});
