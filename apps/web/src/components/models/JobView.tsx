import type { ComponentProps } from "react";
import { Section } from "@/components/ui/Section";
import type { JobBoard, SchemaProfile, WorkflowRun } from "@/lib/api/types";
import { builtInScore, candidateOf, liveOf, noExamLine } from "@/lib/models/board";
import type { IndustryWords } from "@/lib/labels";
import { Contest } from "./Contest";
import { ExamResult } from "./ExamResult";
import { PutToWork } from "./PutToWork";
import { TryIt } from "./TryIt";

interface Props extends Omit<ComponentProps<typeof PutToWork>, "board" | "candidate"> {
  slug: string;
  board: JobBoard;
  columns: SchemaProfile["columns"];
  runs: readonly WorkflowRun[];
  /** The answers the policy holds, never typed into "Try it". */
  outcomes: readonly (string | null | undefined)[];
  words: IndustryWords;
}

export function JobView({ slug, board, columns, runs, outcomes, words, ...put }: Props) {
  const candidate = candidateOf(board);
  const live = liveOf(board);
  const examined = candidate?.exam ? candidate : live?.exam ? live : null;
  // No model reads a column whose personal details are hidden.
  const inputs = columns.filter((column) => (column.kind === "numeric" || column.kind === "categorical") && !column.pii_masked && !outcomes.includes(column.name));
  return (
    <>
      <Contest board={board} runs={runs} />
      {examined ? (
        <ExamResult model={examined} live={examined === live ? null : live} builtIn={builtInScore(board, runs)} words={words} />
      ) : (
        <Section title="The final exam">
          <p className="max-w-prose text-base text-secondary">{noExamLine(board.job)}</p>
        </Section>
      )}
      <PutToWork board={board} candidate={candidate} words={words} {...put} />
      <TryIt slug={slug} model={candidate ?? live ?? board.models[0] ?? null} columns={inputs} words={words} />
    </>
  );
}
