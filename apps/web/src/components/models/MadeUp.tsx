import { ChartCard } from "@/components/charts/ChartCard";
import { DotMap } from "@/components/charts/DotMap";
import { ShapePair } from "@/components/charts/ShapePair";
import { CardRow } from "@/components/ui/CardRow";
import { Section } from "@/components/ui/Section";
import type { DataVersion } from "@/lib/api/types";
import { formatAs, integer } from "@/lib/format";
import { columnName, type IndustryWords } from "@/lib/labels";
import { binText, mapGroups } from "@/lib/models/data";

const MOST_COLUMNS = 6;

interface Props {
  version: DataVersion;
  words: IndustryWords;
  classes: readonly string[];
  safe: readonly string[];
  /** The column a model learned to guess from this version; null when it learned the problems. */
  column: string | null;
}

export function MadeUp({ version, words, classes, safe, column: guessed }: Props) {
  const made = version.made_up;
  const { isValue, keys, nameOf, colorOf, legend } = mapGroups(version.map, words, classes, safe, guessed);
  const hollow = version.map.filter((point) => point.origin === "made_up").length;
  const nameAt = (key: string) => (key ? nameOf(key) : "No named answer");
  const dots = version.map.map((point, index) => ({ id: String(index), x: point.x, y: point.y, color: colorOf(point.problem), hollow: point.origin === "made_up", label: nameAt(point.problem) }));
  const listed = version.map.some((point) => !point.problem) ? [...keys, ""] : keys;
  // The columns that differ most are the ones worth looking at.
  const columns = [...(made?.columns ?? [])].sort((a, b) => a.match - b.match).slice(0, MOST_COLUMNS);
  const apart = made ? Math.round(made.told_apart * 100) : 0;
  const shown = (key: string, isMadeUp: boolean) => version.map.filter((point) => point.problem === key && (point.origin === "made_up") === isMadeUp).length;
  return (
    <Section title="Made-up rows against real ones" line="Extra rows made like the real ones. They are used only where they raised the score.">
      {made ? (
        <div className="num flex max-w-prose flex-col gap-1 text-base">
          <p>
            {integer(made.rows)} made-up rows. A model could tell them apart from real ones {apart} times in 100; 50 would be a coin flip.
          </p>
          <p className="text-secondary">
            {made.used ? "They helped, so they were used" : "They did not help, so they were left out"}: {Math.round(made.score_without)} out of 100 without them, {Math.round(made.score_with)} with them. Exact copies of real rows: {integer(made.exact_copies)}.
          </p>
        </div>
      ) : (
        <p className="text-base text-secondary">No made-up row was needed for version {version.number}.</p>
      )}
      <ChartCard
        height={300}
        empty={dots.length ? null : "Rows will be placed here, like ones near each other."}
        words={{
          finding: hollow ? `${integer(dots.length - hollow)} real rows and ${integer(hollow)} made-up ones, side by side` : `${integer(dots.length)} real rows, the similar ones together`,
          shows: `Each dot is a row; similar rows sit together.${hollow ? " Hollow dots are made up, filled ones are real." : " No made-up row was kept, so none is shown."}`,
          howToRead: `Only closeness means anything; there are no axes. Colour is ${isValue ? "the value it learned to guess" : "the problem"}.`,
          source: `${integer(dots.length)} rows of version ${version.number}.`,
          table: { head: [isValue ? "Value" : "Problem", "Real", "Made up"], rows: listed.map((key) => [nameAt(key), shown(key, false), shown(key, true)]) },
        }}
      >
        {() => <DotMap dots={dots} legend={legend} height={300} />}
      </ChartCard>
      {columns.length ? (
        <CardRow>
          {columns.map((column) => {
            const name = columnName(words, column.column);
            const bins = column.bins.map((bin) => ({ label: binText(words, column.column, bin.label), a: bin.real, b: bin.made_up }));
            return (
              <ChartCard
                key={column.column}
                height={160}
                words={{
                  finding: `${name}: ${Math.round(column.match * 100)} out of 100 alike`,
                  shows: "How often each value comes up, real against made up.",
                  howToRead: "The closer the outline follows the filled shape, the better.",
                  source: "Shares of the real and of the made-up rows.",
                  table: { head: ["Value", "Real", "Made up"], rows: bins.map((b) => [b.label, formatAs("percent", b.a), formatAs("percent", b.b)]) },
                }}
              >
                {() => <ShapePair bins={bins} aLabel="Real" bLabel="Made up" format="percent" />}
              </ChartCard>
            );
          })}
        </CardRow>
      ) : null}
    </Section>
  );
}
