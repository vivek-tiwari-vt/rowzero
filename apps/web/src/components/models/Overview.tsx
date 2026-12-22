import { Button } from "@/components/ui/Button";
import { CardRow } from "@/components/ui/CardRow";
import { Section } from "@/components/ui/Section";
import type { Models, WorkflowRun } from "@/lib/api/types";
import type { IndustryWords } from "@/lib/labels";
import { boardKey, holderOf, type BuiltIn } from "@/lib/models/board";
import { jobQuestion } from "@/lib/models/words";
import { JobCard } from "./JobCard";

interface Props {
  models: Models;
  runs: readonly WorkflowRun[];
  words: IndustryWords;
  builtIn: BuiltIn;
  hrefOf: (job: string) => string;
  onLearn: (target: string) => void;
  /** Why nothing can be started now. */
  why: string | null;
}

/** Also said while the jobs load. */
export const JOBS = { title: "The jobs", line: "Each has its own models and its own exam." };

export function Overview({ models, runs, words, builtIn, hrefOf, onLearn, why }: Props) {
  const others = models.learnable_columns.filter((column) => !models.boards.some((board) => board.job === "column" && board.target === column));
  return (
    <>
      <Section {...JOBS}>
        <CardRow columns={models.boards.length === 2 ? 2 : 3}>
          {models.boards.map((board) => (
            <JobCard
              key={boardKey(board)}
              board={board}
              runs={runs}
              question={jobQuestion(words, board.job, board.target)}
              holder={holderOf(board, runs, builtIn)}
              href={hrefOf(boardKey(board))}
            />
          ))}
        </CardRow>
      </Section>
      {others.length ? (
        <Section title="Can also learn" line={why ?? "Pick a column, and it learns to fill it in from the other values."}>
          <ul className="grid gap-x-12 lg:grid-cols-2">
            {others.map((column) => (
              <li key={column} className="flex flex-wrap items-center justify-between gap-2 border-b py-2">
                <span className="min-w-0 break-words text-base">{jobQuestion(words, "column", column)}</span>
                <Button variant="quiet" disabled={why !== null} onClick={() => onLearn(column)}>
                  Learn this
                </Button>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
    </>
  );
}
