import { ChartCard } from "@/components/charts/ChartCard";
import { ScoreLadder } from "@/components/charts/ScoreLadder";
import { SplitBar } from "@/components/charts/SplitBar";
import { CardRow } from "@/components/ui/CardRow";
import { Section } from "@/components/ui/Section";
import type { Loaded } from "@/hooks/useOwnAi";
import type { ColorKey, LadderRow } from "@/lib/charts";
import { integer } from "@/lib/format";
import { scoresFinding, sourceFinding } from "@/lib/own-ai/findings";
import { shownModel } from "@/lib/own-ai/state";
import { SOURCES, WAYS } from "@/lib/own-ai/words";

const COLOURS: ColorKey[] = ["series-1", "series-2", "series-4", "series-5", "series-3", "series-6"];

/** All the AIs side by side: how each did in its exam, and what it learns from. */
export function Results({ all }: { all: readonly Loaded[] }) {
  const scores = all.flatMap(({ own, run }): LadderRow[] => {
    const model = shownModel(own, run);
    return model?.exam ? [{ id: own.id, label: own.name, value: model.exam.after, low: model.exam.low, high: model.exam.high, note: WAYS[model.way].name }] : [];
  });
  const used = (Object.keys(SOURCES) as (keyof typeof SOURCES)[]).filter((source) => all.some(({ own }) => own.by_source[source]));
  const sources = used.map((source, index) => ({ source, label: SOURCES[source], color: COLOURS[index % COLOURS.length] }));
  const rows = all.flatMap(({ own }) => (own.examples ? [{ id: own.id, label: own.name, parts: sources.map((one) => ({ label: one.label, color: one.color, value: own.by_source[one.source] ?? 0 })) }] : []));
  if (!scores.length && !rows.length) return null;
  const total = all.reduce((sum, { own }) => sum + own.examples, 0);
  return (
    <Section title="How they did" line="Each AI's exam, and what it learns from.">
      <CardRow columns={2}>
        {scores.length ? (
          <ChartCard
            words={{
              finding: scoresFinding(scores),
              shows: "Each AI's score on its own sealed exam, with the range it could have. For a writing job it is how often its answer was preferred.",
              howToRead: "The dot is the score. The line is where it would lie in 95 of 100 such exams. The exams differ, so compare with care.",
              source: "The stored answers to each AI's exam examples.",
              table: { head: ["AI", "Score", "Low", "High"], rows: scores.map((r) => [r.label, Math.round(r.value), Math.round(r.low), Math.round(r.high)]) },
            }}
          >
            {() => <ScoreLadder rows={scores} domain={[0, 100]} notes />}
          </ChartCard>
        ) : null}
        {rows.length ? (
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
