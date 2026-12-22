"use client";

import Link from "next/link";
import { ChartCard, FULL_HEIGHT } from "@/components/charts/ChartCard";
import { LineTrend } from "@/components/charts/LineTrend";
import { NoFigures } from "@/components/site/NoFigures";
import { Section } from "@/components/ui/Section";
import { useProof } from "@/hooks/useFront";
import { ms } from "@/lib/format";
import { count, proofFinding } from "@/lib/front";
import { wordsFor } from "@/lib/labels";

/** The comparison with the usual tool, from the stored test runs, with the cases it loses. */
export function Proof() {
  const proof = useProof();
  const data = proof.data;
  return (
    <Section title="Does it work?" line="RowZero and XGBoost, a common tool for tables, get the same few examples and are tested on rows neither has seen.">
      {proof.error && !data ? (
        <NoFigures onRetry={proof.reload} />
      ) : (
        <div className="needs-script flex flex-col gap-4">
          <ChartCard
            waiting={data ? null : { kind: "line" }}
            empty={data && data.compared === 0 ? "No comparison has been run on this installation yet." : null}
            words={{
              finding: data ? proofFinding(data) : "",
              shows: "Score out of 100 as each gets more examples.",
              howToRead: "Higher is better. Each point is the average over the demo businesses tested with that many examples.",
              source: "Stored test runs of the demo businesses, on made-up data. Run them again in the app.",
              table: { head: ["Examples", "RowZero", "XGBoost", "Businesses"], rows: data ? data.curve.map((row) => [row.anchors, Math.round(row.rowzero), Math.round(row.xgboost), row.businesses]) : [] },
            }}
          >
            {(size) =>
              data ? (
                <LineTrend
                  format="score"
                  height={size === "full" ? FULL_HEIGHT : undefined}
                  labels={data.curve.map((row) => count(row.anchors, "example"))}
                  series={[
                    { id: "rowzero", label: "RowZero", color: "series-1", values: data.curve.map((row) => row.rowzero) },
                    { id: "xgboost", label: "XGBoost", color: "series-2", values: data.curve.map((row) => row.xgboost) },
                  ]}
                />
              ) : null
            }
          </ChartCard>
          {data && data.compared > 0 ? (
            <div className="flex flex-col gap-1">
              <h3 className="text-base font-semibold">Where it loses</h3>
              <ul className="flex flex-col gap-1 text-dense text-secondary">
                {data.behind.slice(0, 4).map((cell) => (
                  <li key={`${cell.slug}${cell.anchors}`}>
                    {wordsFor(cell.slug).business}, {count(cell.anchors, "example")}: XGBoost {Math.round(cell.xgboost)}, RowZero {Math.round(cell.rowzero)}.
                  </li>
                ))}
                {data.behind.length > 4 ? <li>And {data.behind.length - 4} more.</li> : null}
                {data.behind.length === 0 ? <li>XGBoost was not level or ahead in any of the stored comparisons.</li> : null}
                {data.speed && data.speed.rowzeroMs > data.speed.xgboostMs ? (
                  <li>
                    It is slower: {ms(data.speed.rowzeroMs)} against {ms(data.speed.xgboostMs)} to check one order, at the slow end.
                  </li>
                ) : null}
                {data.lessHonest && data.lessHonest.worse > 0 ? (
                  <li>
                    Its stated certainty was further from the truth in {data.lessHonest.worse} of {count(data.lessHonest.of, "comparison")}.
                  </li>
                ) : null}
              </ul>
              <Link href="/arena" className="lone-link self-start text-dense">
                Run the comparison yourself
              </Link>
            </div>
          ) : null}
        </div>
      )}
    </Section>
  );
}
