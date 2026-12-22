import { BarRows } from "@/components/charts/BarRows";
import { ChartCard } from "@/components/charts/ChartCard";
import { Heatmap } from "@/components/charts/Heatmap";
import { Slope } from "@/components/charts/Slope";
import { CardRow } from "@/components/ui/CardRow";
import { Section } from "@/components/ui/Section";
import type { Model } from "@/lib/api/types";
import { CHART_HEIGHT, type Datum } from "@/lib/charts";
import { formatAs, usd } from "@/lib/format";
import { problemOf, type IndustryWords } from "@/lib/labels";
import { examFinding, examLines, foundFinding, foundRows, mixFinding } from "@/lib/models/board";
import { answerName, modelName } from "@/lib/models/words";

interface Props {
  /** The model the exam is about, and the live one beside it (null when it is the live one, or the built-in is). */
  model: Model;
  live: Model | null;
  /** The built-in model's overall score, when it is the one at work. */
  builtIn: number | null;
  words: IndustryWords;
}

export function ExamResult({ model, live, builtIn, words }: Props) {
  const exam = model.exam;
  const found = foundRows(model, live, words);
  const isLive = model.status === "live";
  const byShare = [...found].sort((a, b) => (a.after ?? 2) - (b.after ?? 2));
  const isProblem = model.job === "problem";
  const each = isProblem ? "Problem" : "Answer";
  // Lines need two ends; with one side there is nothing to draw between.
  const isCompared = found.some((row) => row.before !== null && row.after !== null);
  const money: Datum[] = [
    { id: "caught", label: isLive ? "Caught" : "Caught, new", value: exam?.caught_usd ?? null, color: "series-1" },
    ...(live?.exam ? [{ id: "caught-live", label: "Caught, live", value: live.exam.caught_usd ?? null, color: "series-none" as const }] : []),
    { id: "missed", label: isLive ? "Missed" : "Missed, new", value: exam?.missed_usd ?? null, color: "series-2" },
    ...(live?.exam ? [{ id: "missed-live", label: "Missed, live", value: live.exam.missed_usd ?? null, color: "series-none" as const }] : []),
  ];
  const matrix = exam?.confusion;
  const names = (matrix?.labels ?? []).map((key) => (key === "other" ? "Other" : isProblem ? problemOf(words, key).short : answerName(words, model, key)));
  const byEach = !found.length ? null : isCompared ? (
    <ChartCard
      words={{
        finding: foundFinding(found),
        shows: "The model live now on the left, this one on the right.",
        howToRead: `A line going up means the new model finds more of that ${each.toLowerCase()}.`,
        source: `${exam?.rows} exam rows.`,
        table: { head: [each, "Live now", "This one"], rows: found.map((r) => [r.name ?? r.label, formatAs("percent", r.before), formatAs("percent", r.after)]) },
      }}
    >
      {() => <Slope rows={found} beforeLabel="Live now" afterLabel="This one" format="percent" height={CHART_HEIGHT.mid} />}
    </ChartCard>
  ) : (
    <ChartCard
      words={{
        finding: foundFinding(found),
        shows: `How many of each ${each.toLowerCase()} ${isLive ? "the model at work" : "this model"} found in the exam.`,
        howToRead: "A longer bar is more of them found. The one it misses most stands first.",
        source: `${exam?.rows} exam rows.`,
        table: { head: [each, "Found"], rows: found.map((r) => [r.name ?? r.label, formatAs("percent", r.after)]) },
      }}
    >
      {() => <BarRows rows={byShare.map((r) => ({ id: r.id, label: r.label, value: r.after }))} lead={byShare[0]?.id} max={1} format="percent" height={CHART_HEIGHT.mid} fills />}
    </ChartCard>
  );
  return (
    <Section title="The final exam" line={`${modelName(model.family)}, no. ${model.number}, on rows it never saw.`}>
      <div className="flex max-w-prose flex-col gap-1">
        <p className="text-title font-semibold">{examFinding(model, words)}</p>
        {examLines(model, words, live, builtIn).map((line) => (
          <p key={line} className="num text-base text-secondary">
            {line}
          </p>
        ))}
      </div>
      {matrix ? (
        <CardRow>
          {byEach}
          <ChartCard
            words={{
              finding: mixFinding(matrix.counts, names),
              shows: `Rows are what the ${words.noun.one} really was, columns what the model said.`,
              howToRead: "The diagonal is right answers. Any other strong cell is a mix-up.",
              source: `${exam?.rows} exam rows.`,
              table: { head: ["Really", ...names], rows: matrix.counts.map((counts, i) => [names[i], ...counts]) },
            }}
          >
            {() => <Heatmap ramp="cool" format="count" height={CHART_HEIGHT.mid} columns={names} rows={matrix.counts.map((counts, i) => ({ id: matrix.labels[i], label: names[i], cells: counts.map((value) => ({ value })) }))} />}
          </ChartCard>
        </CardRow>
      ) : (
        byEach
      )}
      {exam?.caught_usd != null ? (
        <ChartCard
          height={160}
          words={{
            finding: `It catches ${usd(exam.caught_usd)} of trouble and misses ${usd(exam.missed_usd ?? 0)}`,
            shows: `Money on the exam ${words.noun.many} that had a problem: what it flagged and what slipped through.`,
            howToRead: "A longer caught bar and a shorter missed bar are better.",
            source: `${exam.rows} exam rows.`,
            table: { head: ["What", "Money"], rows: money.map((d) => [d.label, formatAs("usd", d.value)]) },
          }}
        >
          {() => <BarRows rows={money} format="usd" />}
        </ChartCard>
      ) : null}
    </Section>
  );
}
