import { ChartCard } from "@/components/charts/ChartCard";
import { ScoreLadder } from "@/components/charts/ScoreLadder";
import type { OwnAiOut, WorkflowRun } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { examFinding, guessLines, learnedBy, storyHeight, storyRows } from "@/lib/own-ai/findings";
import { shownModel } from "@/lib/own-ai/state";
import { WAYS } from "@/lib/own-ai/words";
import { formatAs } from "@/lib/format";
import { ByAnswerCard } from "./ByAnswerCard";
import { ExamAnswers } from "./ExamAnswers";
import { Step } from "./Step";

export function ExamStep({ own, run }: { own: OwnAiOut; run: WorkflowRun | null }) {
  const model = shownModel(own, run);
  const exam = model?.exam;
  if (!model || !exam) return <Step title="How did it do in the exam?" answer="No model has sat the exam yet. The exam is a sealed fifth of your examples, never learned from." isDone={false} />;
  const sat = own.models.flatMap((one) => (one.exam ? [{ one, exam: one.exam, name: `${WAYS[one.way].name}, try ${one.number}${one.is_old_exam ? " (older exam)" : ""}` }] : []));
  const byAnswer = Object.entries(exam.by_answer).map(([label, value]) => ({ id: label, label, value }));
  // One attempt tells its own story, a row for each score; several are compared, each with its score before as a dot.
  const isAlone = sat.length === 1;
  const rows = isAlone
    ? storyRows(sat[0].exam, sat[0].one, sat[0].one.id === own.live_id)
    : sat.map(({ one, exam, name }) => ({
        id: one.id,
        label: name,
        value: exam.after,
        low: exam.low,
        high: exam.high,
        before: exam.before ?? undefined,
        note: one.base ?? WAYS[one.way].real,
        isLive: one.id === own.live_id,
      }));
  const lines = isAlone ? [] : guessLines(sat.map(({ one }) => one));
  const offList = Math.round((exam.off_list_after ?? 0) * 100);
  return (
    <>
      <Step title="How did it do in the exam?" answer={`${Math.round(exam.after)} out of 100, between ${Math.round(exam.low)} and ${Math.round(exam.high)}, on ${exam.rows} examples it had not seen.`} isDone={false}>
        <div className="flex flex-col gap-4">
          {exam.rows < 100 ? <p className="text-base text-warn">With {exam.rows} exam examples the score is rough: read the range, not the number.</p> : null}
          <div className="grid gap-4 lg:grid-cols-5">
            <div className={cn("min-w-0", byAnswer.length ? "lg:col-span-2" : "lg:col-span-5")}>
              <ChartCard
                words={{
                  finding: examFinding(own.kind, exam.before, exam.after, exam.outcome),
                  shows: isAlone ? "Its score on the sealed exam, beside what there is to compare it with." : "Each attempt's score on the sealed exam, with the range it could have.",
                  howToRead: "The dot is the score. The line is where it would lie in 95 of 100 such exams.",
                  source: `The stored answers to ${exam.rows} exam examples.`,
                  table: {
                    head: ["Attempt", "Before training", "Score", "Low", "High"],
                    rows: sat.map(({ exam, name }) => [name, formatAs("score", exam.before), formatAs("score", exam.after), formatAs("score", exam.low), formatAs("score", exam.high)]),
                  },
                }}
              >
                {() => (
                  <>
                    <ScoreLadder rows={rows} domain={[0, 100]} notes lines={lines} rowHeight={storyHeight(rows.length, byAnswer.length)} />
                    {offList > 0 ? (
                      <p className="text-dense text-secondary">
                        Answers that were not on the list: {offList} in 100{exam.off_list_before === null ? "" : `, before training ${Math.round(exam.off_list_before * 100)} in 100`}.
                      </p>
                    ) : null}
                  </>
                )}
              </ChartCard>
            </div>
            {byAnswer.length ? (
              <div className="min-w-0 lg:col-span-3">
                <ByAnswerCard rows={byAnswer} learned={learnedBy(own.learned_by_answer, model)} />
              </div>
            ) : null}
          </div>
        </div>
      </Step>
    <ExamAnswers key={model.id} ownId={own.id} modelId={model.id} total={exam.rows} kind={own.kind} />
    </>
  );
}
