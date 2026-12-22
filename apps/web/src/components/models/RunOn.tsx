import { Section } from "@/components/ui/Section";
import { Question } from "@/components/workflows/Question";
import { RunView } from "@/components/workflows/RunView";
import type { useWorkflows } from "@/hooks/useWorkflows";
import type { Me, WorkflowRun } from "@/lib/api/types";
import type { IndustryWords } from "@/lib/labels";
import { refusal } from "@/lib/roles";
import { questionOf } from "@/lib/workflows/facts";
import { KIND_WORDS } from "@/lib/workflows/run";

/** The run's own element, which takes the focus after its question is answered. */
export const RUN_ON = "the-run";

interface Props {
  run: WorkflowRun;
  onAnswered: () => void;
  answer: ReturnType<typeof useWorkflows>["answer"];
  words: IndustryWords;
  me: Me | null;
  isStopped: boolean;
}

/** The run that is on, or that was just started here: its question first, then its steps. */
export function RunOn({ run, onAnswered, answer, words, me, isStopped }: Props) {
  const { name, permission } = KIND_WORDS[run.kind];
  const question = run.status === "needs_you" ? questionOf(run, words) : null;
  return (
    <Section title={name} line={run.status === "running" ? "Running now. Only one job runs at a time." : undefined}>
      {question ? (
        <Question
          job={name}
          question={question}
          isPrimary
          pending={answer.pending}
          why={refusal(me, permission)}
          yesWhy={isStopped ? "Start again first: nothing changes while everything is stopped." : null}
          error={answer.error?.detail ?? null}
          onAnswer={(go) => void answer.run(run.id, go).then((answered) => answered && onAnswered())}
        />
      ) : null}
      <div id={RUN_ON} tabIndex={-1}>
        <RunView key={run.id} run={run} words={words} />
      </div>
    </Section>
  );
}
