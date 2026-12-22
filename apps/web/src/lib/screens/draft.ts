/** A screen that is being written, or was written and is not kept yet. */
import type { ScreenCreate } from "../api/types.ts";
import { shortTitle } from "./programs.ts";

export interface Draft {
  title: string;
  question: string;
  /** What was asked to be different, when a screen was changed. */
  change: string | null;
  program: string;
  /** How it is kept; null when it is kept already. */
  source: ScreenCreate["source"] | null;
  /** The program is a finished screen, so it can be kept. */
  isWhole: boolean;
  isWriting: boolean;
}

/** The screen that is to be changed. */
export type Base = Pick<Draft, "title" | "question" | "program" | "source"> & Partial<Pick<Draft, "change" | "isWhole">>;

export const startDraft = (asked: string, base?: Base): Draft => ({
  title: base?.title ?? shortTitle(asked),
  question: base?.question ?? asked,
  change: base ? asked : null,
  program: "",
  source: "generated",
  isWhole: false,
  isWriting: true,
});

/** A change that failed leaves the screen as it was; a new screen keeps the lines that passed the check. */
export function failedDraft(asked: string, lines: string, base?: Base): Draft {
  if (!base) return { ...startDraft(asked), program: lines, isWriting: false };
  const { title, question, program, source, change = null, isWhole = true } = base;
  return { title, question, program, source, change, isWhole, isWriting: false };
}
