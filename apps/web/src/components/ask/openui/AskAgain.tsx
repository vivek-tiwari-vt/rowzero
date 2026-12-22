"use client";

import { ACTION_STEPS, useTriggerAction } from "@openuidev/react-lang";
import { useOnChange } from "@/hooks/useOnChange";

/** Asks every query again each time `asked` grows. Nothing is built anew, so a chosen filter stays. */
export function AskAgain({ asked, queries }: { asked: number; queries: () => readonly string[] }) {
  const trigger = useTriggerAction();
  useOnChange(asked, () => void trigger("", undefined, { steps: queries().map((statementId) => ({ type: ACTION_STEPS.Run, refType: "query" as const, statementId })) }));
  return null;
}
