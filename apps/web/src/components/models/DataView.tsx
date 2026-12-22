import { ChartCard } from "@/components/charts/ChartCard";
import { SplitBar } from "@/components/charts/SplitBar";
import { DataCell, DataRow, DataTable } from "@/components/ui/DataTable";
import { LoadError } from "@/components/ui/LoadError";
import { Section } from "@/components/ui/Section";
import { useWorkshopData } from "@/hooks/useModels";
import { dataCsvUrl } from "@/lib/api/url";
import { integer } from "@/lib/format";
import type { JobBoard } from "@/lib/api/types";
import type { IndustryWords } from "@/lib/labels";
import { originName, ORIGIN_COLORS, type Origin } from "@/lib/models/words";
import { dayTime } from "@/lib/when";
import { Cleaned } from "./Cleaned";
import { MadeUp } from "./MadeUp";
import { Waiting } from "./Waiting";

interface Props {
  slug: string;
  signal: string;
  words: IndustryWords;
  classes: readonly string[];
  safe: readonly string[];
  boards: readonly JobBoard[];
}

export function DataWaiting() {
  return (
    <Section title="What there is to learn from">
      <Waiting shows="Every row that could be learned from right now." />
    </Section>
  );
}

export function DataView({ slug, signal, words, classes, safe, boards }: Props) {
  const { data, error, reload } = useWorkshopData(slug, signal);
  if (error && !data) return <LoadError error={error} onRetry={reload} />;
  if (!data) return <DataWaiting />;
  const parts = (Object.keys(ORIGIN_COLORS) as Origin[]).flatMap((origin) => {
    const value = data.available[origin] ?? 0;
    return value ? [{ label: originName(origin, words.noun), value, color: ORIGIN_COLORS[origin] }] : [];
  });
  const total = parts.reduce((sum, part) => sum + part.value, 0);
  const newest = data.versions[0];
  // The version does not say what it was made for; the models made from it do.
  const guessed = boards.find((board) => board.job === "column" && board.models.some((model) => model.data_number === newest?.number));
  return (
    <>
      <Section title="What there is to learn from" line={`${integer(data.exam_rows)} more ${data.exam_rows === 1 ? "row is" : "rows are"} kept aside for the exam. ${integer(data.new_since_last)} ${data.new_since_last === 1 ? "is" : "are"} new since the last clean data.`}>
        <ChartCard
          height={160}
          empty={total ? null : "Examples, corrections and known outcomes will be counted here."}
          legend={parts.map((p) => ({ label: `${p.label}, ${integer(p.value)}`, color: p.color }))}
          words={{
            finding: `${integer(total)} ${total === 1 ? "row" : "rows"} to learn from`,
            shows: "Every row that could be learned from right now, by where it came from.",
            howToRead: "The whole bar is all the rows; each colour is one origin.",
            source: "The stored examples, corrections and outcomes.",
            table: { head: ["From", "Rows"], rows: parts.map((p) => [p.label, p.value]) },
          }}
        >
          {() => <SplitBar rows={[{ id: "rows", label: "Rows to learn from", parts }]} />}
        </ChartCard>
      </Section>
      <Section title="Clean data, by version" line="Each run cleans the rows and keeps what it learned from.">
        {newest ? (
          <DataTable
            caption="Clean data versions"
            columns={[{ key: "n", label: "Version" }, { key: "at", label: "Made" }, { key: "kept", label: "Kept", align: "right" }, { key: "removed", label: "Left out", align: "right" }, { key: "get", label: "Download" }]}
          >
            {data.versions.map((version) => (
              <DataRow key={version.id}>
                <DataCell className="num">{version.number}</DataCell>
                <DataCell>{dayTime(version.created_at)}</DataCell>
                <DataCell align="right">{integer(version.kept)}</DataCell>
                <DataCell align="right">{integer(version.removed)}</DataCell>
                <DataCell>
                  <a className="hit text-accent-text underline" href={dataCsvUrl(version.id)} download>
                    Version {version.number} as CSV
                  </a>
                </DataCell>
              </DataRow>
            ))}
          </DataTable>
        ) : (
          <p className="text-base text-secondary">Nothing has been cleaned yet. Make a better one, and the first version appears here.</p>
        )}
      </Section>
      {newest ? (
        <>
          <Cleaned version={newest} words={words} classes={classes} column={guessed?.target ?? null} />
          <MadeUp version={newest} words={words} classes={classes} safe={safe} column={guessed?.target ?? null} />
        </>
      ) : null}
    </>
  );
}
