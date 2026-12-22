"use client";

import { memo } from "react";
import { BarRows } from "@/components/charts/BarRows";
import { ChartCard, FULL_HEIGHT } from "@/components/charts/ChartCard";
import { Heatmap } from "@/components/charts/Heatmap";
import { Histogram } from "@/components/charts/Histogram";
import { LineTrend } from "@/components/charts/LineTrend";
import { CardRow } from "@/components/ui/CardRow";
import { Section } from "@/components/ui/Section";
import type { Observability } from "@/lib/api/types";
import { CHART_HEIGHT } from "@/lib/charts";
import { busyFinding, responseFinding, speedFinding, stepsFinding, type Noun } from "@/lib/findings/record";
import { formatAs } from "@/lib/format";
import { bucketLabel, slowSteps, speedBins, speedGrid } from "@/lib/record/shape";

/** A plot of the first row with what stands under it, so nothing jumps when it arrives. */
const ROW = CHART_HEIGHT.low + 32;

export const Speed = memo(function Speed({ figures, noun }: { figures: Observability | null; noun: Noun }) {
  const bins = speedBins(figures?.speed ?? []);
  const steps = slowSteps(figures?.steps ?? []);
  const grid = figures ? speedGrid(figures) : { columns: [], rows: [] };
  const hasOrders = (figures?.orders ?? 0) > 0;
  const buckets = figures?.buckets ?? [];
  const labels = buckets.map((bucket) => bucketLabel(bucket.at, figures?.hours ?? 24));
  const usual = buckets.map((bucket) => bucket.p50_ms ?? null);
  const slow = buckets.map((bucket) => bucket.p95_ms ?? null);
  const timed = slow.some((value) => value !== null);

  return (
    <Section title="How fast is it?" line={`Where the time goes, and when the ${noun.many} come.`}>
      <CardRow columns={3}>
        <ChartCard
          height={ROW}
          waiting={figures ? null : { kind: "line" }}
          empty={figures && !timed ? `A line appears here once ${noun.many} are checked.` : null}
          words={{
            finding: figures ? responseFinding(slow, noun) : "",
            shows: `How long checking one ${noun.one} took over time.`,
            howToRead: `The lower line is the usual time: half were quicker. The upper line is the slow end: 95 in 100 were quicker. A gap means no ${noun.one} came in.`,
            source: `The measured checks of ${formatAs("count", figures?.orders ?? 0)} ${noun.many}.`,
            table: { head: ["From", "Usual, ms", "Slow end, ms"], rows: labels.map((label, i) => [label, usual[i] === null ? `no ${noun.one}` : Math.round(usual[i]), slow[i] === null ? `no ${noun.one}` : Math.round(slow[i])]) },
          }}
        >
          {(size) => (
            <LineTrend
              labels={labels}
              series={[
                { id: "p95", label: "Slow end", color: "series-2", values: slow },
                { id: "p50", label: "Usual", color: "series-1", values: usual },
              ]}
              format="ms"
              height={size === "full" ? FULL_HEIGHT : CHART_HEIGHT.low}
            />
          )}
        </ChartCard>
        <ChartCard
          height={ROW}
          waiting={figures ? null : { kind: "bars" }}
          empty={figures && !hasOrders ? `A bar appears here for each time range once ${noun.many} are checked.` : null}
          words={{
            finding: figures ? speedFinding(bins, noun) : "",
            shows: `How many ${noun.many} took how long.`,
            howToRead: `Each bar is a range of time. A taller bar means more ${noun.many} took that long.`,
            source: `The ${noun.many} checked in the chosen stretch.`,
            table: { head: ["Time", "How many"], rows: bins.map((bin) => [bin.label, bin.value]) },
          }}
        >
          {(size) => <Histogram bins={bins} format="count" height={size === "full" ? FULL_HEIGHT : CHART_HEIGHT.low} />}
        </ChartCard>
        <ChartCard
          height={ROW}
          waiting={figures ? null : { kind: "rows", rows: 6 }}
          empty={figures && steps.length === 0 ? "Each step gets a bar here once one has run." : null}
          words={{
            finding: figures ? stepsFinding(steps) : "",
            shows: `The slowest of the steps that checking one ${noun.one} takes, by their slow end.`,
            howToRead: "A bar is the time that 95 in 100 runs of the step stayed under.",
            source: "Every timed run of these steps in the chosen stretch. Training and comparing models also run “The model works it out”.",
            table: { head: ["Step", "Slow end, ms"], rows: steps.map((step) => [step.label, Math.round(step.value * 100) / 100]) },
          }}
        >
          {(size) => <BarRows rows={steps} format="ms" height={size === "full" ? FULL_HEIGHT : CHART_HEIGHT.low} />}
        </ChartCard>
      </CardRow>
      <ChartCard
        waiting={figures ? null : { kind: "cells" }}
        empty={figures && !hasOrders ? `A grid of busy times appears here once ${noun.many} are checked.` : null}
        words={{
          finding: figures ? busyFinding(figures.buckets, grid.columns, noun) : "",
          shows: `When ${noun.many} came in, and how long they took.`,
          howToRead: `Time runs to the right and slower ${noun.many} sit higher. The scale under the grid shows which colour means more ${noun.many}.`,
          source: `The ${noun.many} of the chosen stretch, in pieces of ${figures?.bucket_minutes ?? 30} minutes.`,
          table: { head: ["From", ...grid.rows.map((row) => row.label)], rows: grid.columns.map((column, c) => [column, ...grid.rows.map((row) => row.cells[c].value)]) },
        }}
      >
        {(size) => <Heatmap columns={grid.columns} rows={grid.rows} ramp="cool" format="count" showValues={false} height={size === "full" ? FULL_HEIGHT : CHART_HEIGHT.low} />}
      </ChartCard>
    </Section>
  );
});
