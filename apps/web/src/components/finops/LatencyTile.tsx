"use client";

import { Histogram } from "@/components/charts/old/Histogram";
import { Tile } from "@/components/ui/Tile";
import { latencyHistogram } from "@/lib/chartData";
import { integer, ms } from "@/lib/format";
import { useStream } from "@/state/stream";

/** The spread of `gpu_latency_ms` over the workspace's recent decisions, with P50 and P95 taken from the same rows. */
export function LatencyTile() {
  const { decisions } = useStream().state;
  const { n, bins, p50, p95 } = latencyHistogram(decisions);
  const lines =
    p50 === null || p95 === null
      ? []
      : [
          { value: p50, label: `P50 ${ms(p50)}`, token: "text-secondary" },
          { value: p95, label: `P95 ${ms(p95)}`, token: "accent-text" },
        ];

  return (
    <Tile title="Latency distribution" scope={n > 0 ? `last ${integer(n)} rows` : undefined}>
      <Histogram bins={bins} lines={lines} format={ms} unit="Rows" label="GPU latency per decision, rows per latency range" empty={n === 0 ? "Fills as rows are scored" : null} height={120} />
      {n > 0 ? <p className="text-micro text-muted">P50 and P95 are computed from these {integer(n)} rows, by nearest rank.</p> : null}
    </Tile>
  );
}
