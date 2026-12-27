import { ChartCard } from "@/components/charts/ChartCard";
import { ScoreLadder } from "@/components/charts/ScoreLadder";
import { SplitBar } from "@/components/charts/SplitBar";
import { CardRow } from "@/components/ui/CardRow";
import { Section } from "@/components/ui/Section";
import type { Loaded } from "@/hooks/useOwnAi";
import type { ColorKey, LadderRow } from "@/lib/charts";
import { integer } from "@/lib/format";
import { count, examFinding, learnedBy, scoresFinding, sourceFinding, guessLines, storyHeight, storyRows } from "@/lib/own-ai/findings";
import { shownModel } from "@/lib/own-ai/state";
import { SOURCES, WAYS } from "@/lib/own-ai/words";
import { ByAnswerCard } from "./ByAnswerCard";

const COLOURS: ColorKey[] = ["series-1", "series-2", "series-3", "series-4", "series-5", "series-6"];

/** How the trained AIs did. One alone is not ranked against itself: it shows its own exam, answer by answer. */
export function Results({ all }: { all: readonly Loaded[] }) {
  const sat = all.flatMap(({ own, run }) => {
    const model = shownModel(own, run);
    return model?.exam ? [{ own, model, exam: model.exam }] : [];
  });
  const scores: LadderRow[] = sat.map(({ own, model, exam }) => ({ id: own.id, label: own.name, value: exam.after, low: exam.low, high: exam.high, note: WAYS[model.way].name }));
  const used = (Object.keys(SOURCES) as (keyof typeof SOURCES)[]).filter((source) => all.some(({ own }) => own.by_source[source]));
  const sources = used.map((source, index) => ({ source, label: SOURCES[source], color: COLOURS[index % COLOURS.length] }));
  const rows = all.flatMap(({ own }) => (own.examples ? [{ id: own.id, label: own.name, parts: sources.map((one) => ({ label: one.label, color: one.color, value: own.by_source[one.source] ?? 0 })) }] : []));
  if (!scores.length && !rows.length) return null;
  const total = all.reduce((sum, { own }) => sum + own.examples, 0);
  const only = sat.length === 1 ? sat[0] : null;
  const byAnswer = only ? Object.entries(only.exam.by_answer).map(([label, value]) => ({ id: label, label, value })) : [];
  // One alone: a row for each score it has, as high as the bars beside them.
  const ladder = only ? storyRows(only.exam, only.model, false) : scores;
  const line = only
    ? `${only.own.name} learned from ${count(only.model.learned_from, "example")}. Its exam had ${count(only.exam.rows, "question")}.${only.model.referee?.outcome === "caution" ? " Check the referee’s warning before relying on the score." : ""}`
    : "Each AI's exam, and what it learns from.";
  return (
    <Section title="How they did" line={line}>
      <CardRow columns={2}>
        {scores.length ? (
          <ChartCard
            words={{
              finding: only ? examFinding(only.own.kind, only.exam.before, only.exam.after, only.exam.outcome) : scoresFinding(scores),
              shows: "The score on a sealed exam, with the range it could have. For a writing job it is how often its answer was preferred.",
              howToRead: only ? "Each dot is a score. The line is where the exam score would lie in 95 of 100 such exams." : "The dot is the score. The line is where it would lie in 95 of 100 such exams. The exams differ, so compare with care.",
              source: "The stored answers to each AI's exam examples.",
              table: { head: [only ? "Score of" : "AI", "Score", "Low", "High"], rows: ladder.map((r) => [r.label, Math.round(r.value), ...[r.low, r.high].map((end) => (Number.isFinite(end) ? Math.round(end) : "Not measured"))]) },
            }}
          >
            {() => <ScoreLadder rows={ladder} domain={[0, 100]} notes lines={only ? [] : guessLines(sat.map((one) => one.model))} rowHeight={only ? storyHeight(ladder.length, byAnswer.length) : undefined} />}
          </ChartCard>
        ) : null}
        {byAnswer.length ? (
          <ByAnswerCard rows={byAnswer} learned={only ? learnedBy(only.own.learned_by_answer, only.model) : {}} />
        ) : rows.length ? (
          <ChartCard
            legend={sources}
            words={{
              finding: sourceFinding(total, sources.length),
              shows: "How many examples each AI has, and where they came from.",
              howToRead: "The longer the bar, the more examples. All bars share one scale.",
              source: `The ${integer(total)} examples that were not removed.`,
              table: { head: ["AI", ...sources.map((one) => one.label)], rows: rows.map((row) => [row.label, ...row.parts.map((part) => part.value)]) },
            }}
          >
            {() => <SplitBar rows={rows} />}
          </ChartCard>
        ) : null}
      </CardRow>
    </Section>
  );
}
