import { BarRows } from "@/components/charts/BarRows";
import { ChartCard } from "@/components/charts/ChartCard";
import { ScoreLadder } from "@/components/charts/ScoreLadder";
import type { OwnAiOut, WorkflowRun } from "@/lib/api/types";
import type { LadderRow } from "@/lib/charts";
import { formatAs } from "@/lib/format";
import { byAnswerFinding, examFinding } from "@/lib/own-ai/findings";
import { shownModel } from "@/lib/own-ai/state";
import { WAYS } from "@/lib/own-ai/words";
import { Step } from "./Step";

export function ExamStep({ own, run }: { own: OwnAiOut; run: WorkflowRun | null }) {
  const model = shownModel(own, run);
  const exam = model?.exam;
  if (!model || !exam) return <Step title="How did it do in the exam?" answer="No model has sat the exam yet. The exam is a sealed fifth of your examples, never learned from." isDone={false} />;
  const sat = own.models.flatMap((one) => (one.exam ? [{ one, exam: one.exam, name: `${WAYS[one.way].name}, try ${one.number}${one.is_old_exam ? " (older exam)" : ""}` }] : []));
  // A score from before training has no range of its own, so it is not drawn as a row: it is in the note and the table.
  const rows: LadderRow[] = sat.map(({ one, exam, name }) => ({
    id: one.id,
    label: name,
    value: exam.after,
    low: exam.low,
    high: exam.high,
    note: `${one.base ?? WAYS[one.way].real}${exam.before === null ? "" : `, before training ${Math.round(exam.before)}`}`,
    isLive: one.id === own.live_id,
  }));
  const befores = [...new Set(sat.flatMap(({ exam }) => (exam.before === null ? [] : [Math.round(exam.before)])))];
  const byAnswer = Object.entries(exam.by_answer).map(([label, value]) => ({ id: label, label, value }));
  return (
    <Step title="How did it do in the exam?" answer={`${Math.round(exam.after)} out of 100, between ${Math.round(exam.low)} and ${Math.round(exam.high)}, on ${exam.rows} examples it had not seen.`} isDone={false}>
      <div className="flex flex-col gap-4">
        {exam.rows < 100 ? <p className="text-base text-warn">With {exam.rows} exam examples the score is rough: read the range, not the number.</p> : null}
        <ChartCard
          words={{
            finding: examFinding(own.kind, exam.before, exam.after, exam.outcome),
            shows: "Each attempt's score on the sealed exam, with the range it could have, and its score before training where there is one.",
            howToRead: "The dot is the score. The line is where it would lie in 95 of 100 such exams.",
            source: `The stored answers to ${exam.rows} exam examples.`,
            table: {
              head: ["Attempt", "Before training", "Score", "Low", "High"],
              rows: sat.map(({ exam, name }) => [name, formatAs("score", exam.before), formatAs("score", exam.after), formatAs("score", exam.low), formatAs("score", exam.high)]),
            },
          }}
        >
          {() => <ScoreLadder rows={rows} domain={[0, 100]} notes line={befores.length === 1 ? { value: befores[0], label: "before training" } : undefined} />}
        </ChartCard>
        {exam.off_list_after !== null ? (
          <p className="max-w-prose text-base text-secondary">
            Answers that were not on the list: {Math.round(exam.off_list_after * 100)} in 100{exam.off_list_before === null ? "" : `, before training ${Math.round(exam.off_list_before * 100)} in 100`}.
          </p>
        ) : null}
        {byAnswer.length ? (
          <ChartCard
            words={{
              finding: byAnswerFinding(byAnswer),
              shows: "The score for each answer on its own.",
              howToRead: "A full bar is every one of that answer found, and nothing else taken for it.",
              source: "The same exam, counted one answer at a time.",
              table: { head: ["Answer", "Score"], rows: byAnswer.map((r) => [r.label, Math.round(r.value)]) },
            }}
          >
            {() => <BarRows rows={byAnswer} max={100} format="score" />}
          </ChartCard>
        ) : null}
      </div>
    </Step>
  );
}
