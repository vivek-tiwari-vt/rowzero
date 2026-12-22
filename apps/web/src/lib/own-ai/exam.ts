/** The exam's answers side by side: what training changed, counted over the whole exam. */
import type { ExamAnswer } from "../api/types.ts";
import { integer } from "../format.ts";

/** The most the server gives in one answer, and as many as an exam can hold: all are loaded at once. */
export const EXAM_MOST = 240;
export const EXAM_FIRST = 6;
export const EXAM_PAGE = 20;

/** A sorting job sends null both for "not asked" and for an answer off the list; only the second is marked wrong. */
const wasAsked = ({ before, is_right_before }: ExamAnswer): boolean => before !== null || is_right_before !== null;

export const isChanged = (answer: ExamAnswer): boolean => wasAsked(answer) && answer.before !== answer.after;

export const canCompare = (rows: readonly ExamAnswer[]): boolean => rows.some(wasAsked);

export const answerWords = (text: string | null, isRight: boolean | null | undefined): string => text ?? (typeof isRight === "boolean" ? "Not on the list" : "Not asked");

/** Wrong before and right after; for a writing job, the second AI preferred the new answer. */
const isBetter = (answer: ExamAnswer): boolean => answer.vote === "new" || (answer.is_right_before === false && answer.is_right_after === true);

/** With nothing from before training: how many it got right. */
function rightFinding(rows: readonly ExamAnswer[]): string {
  const all = integer(rows.length);
  // A writing job has no right or wrong to count.
  if (rows.every((row) => row.is_right_after === null)) return `It answered ${integer(rows.filter((row) => row.after !== null).length)} of ${all} ${rows.length === 1 ? "question" : "questions"}`;
  return `It got ${integer(rows.filter((row) => row.is_right_after).length)} of ${all} right`;
}

/** `rows` is the whole exam, so the order the server gives them in does not change what is said. */
export function examAnswersFinding(rows: readonly ExamAnswer[]): string {
  if (!rows.length) return "The answers of this exam were not kept";
  if (!canCompare(rows)) return rightFinding(rows);
  const all = integer(rows.length);
  const changed = rows.filter(isChanged);
  if (!changed.length) return `Training changed none of ${all} answers`;
  return `Training changed ${integer(changed.length)} of ${all} answers, ${integer(changed.filter(isBetter).length)} for the better`;
}

export const VOTE_WORDS: Record<NonNullable<ExamAnswer["vote"]>, string> = {
  new: "The AI that judges preferred the answer after training.",
  start: "The AI that judges preferred the answer before training.",
  neither: "The AI that judges preferred neither.",
};
