import { AreaTrend } from "@/components/charts/old/AreaTrend";
import { BarRows } from "@/components/charts/old/BarRows";
import { LineTrend } from "@/components/charts/old/LineTrend";
import type { TrendSeries } from "@/components/charts/old/Trend";
import { Tile } from "@/components/ui/Tile";
import type { ArenaRunRecord } from "@/lib/api/types";
import { chartRows, emptyNote, laneFigures, LANES, rowTotal, score, type ArenaState } from "@/lib/arena";
import { laneBars, laneToken } from "@/lib/chartData";
import { integer, ms, usd } from "@/lib/format";
import { PastRuns } from "./PastRuns";
import { ConfusionPlaceholder, ConfusionTile } from "./ConfusionTile";
import { ExposureTile } from "./ExposureTile";

const SERIES: TrendSeries[] = LANES.map(({ id, name }) => ({ key: id, name, token: laneToken[id] }));

/** The chart tiles of `/arena`. Lines and area follow the progress events; everything else fills from the summary. */
export function ArenaCharts({ state, runs, onShow }: { state: ArenaState; runs: readonly ArenaRunRecord[]; onShow: (run: ArenaRunRecord) => void }) {
  const { summary } = state;
  // A stored run has no progress events: the rolling tiles are left out and the stored runs lead the grid.
  const stored = state.storedAt !== null;
  const total = rowTotal(state);
  const scope = total > 0 ? `${integer(total)} test rows` : undefined;
  const progressNote = emptyNote(state, "progress");
  const summaryNote = emptyNote(state, "summary");
  const reference = summary?.zero_day_start != null ? { x: summary.zero_day_start, label: "Zero-day shift", token: "status-warn" } : undefined;
  const xDomain = total > 0 ? ([0, total] as const) : undefined;
  const titleOf = (row: { done: number }) => `${integer(row.done)} of ${integer(total)} rows`;
  const drawKey = summary ? "final" : "live";

  return (
    <div className="grid grid-cols-1 gap-4 min-[1180px]:grid-cols-2">
      {stored ? null : (
        <>
          <Tile title="Rolling Macro-F1" scope={scope}>
            <LineTrend
              key={drawKey}
              rows={chartRows(state.points, "macroF1")}
              xKey="done"
              series={SERIES}
              format={score}
              titleOf={titleOf}
              xFormat={integer}
              xDomain={xDomain}
              yDomain={[0, 1]}
              reference={reference}
              live={!summary}
              empty={progressNote}
              label="Rolling Macro-F1 of each lane over the test rows"
              xCaption="Rows scored"
            />
          </Tile>
          <Tile title="Cumulative net saved" scope={scope}>
            <AreaTrend
              key={drawKey}
              rows={chartRows(state.points, "net")}
              xKey="done"
              series={SERIES}
              format={usd}
              titleOf={titleOf}
              xFormat={integer}
              xDomain={xDomain}
              yDomain={["auto", "auto"]}
              reference={reference}
              live={!summary}
              empty={progressNote}
              label="Cumulative net dollars saved by each lane over the test rows"
              xCaption="Rows scored"
            />
          </Tile>
        </>
      )}
      <Tile title="P95 latency per row" scope="batches of 25">
        <BarRows rows={laneBars(LANES, laneFigures(summary, "p95_latency_ms"), ms)} label="P95 latency per row for each lane" empty={summaryNote} />
      </Tile>
      <Tile title="Cost per 10,000 decisions">
        <BarRows rows={laneBars(LANES, laneFigures(summary, "cost_per_10k_usd"), (value) => usd(value, 2), "not configured")} label="Cost per 10,000 decisions for each lane" empty={summaryNote} />
      </Tile>
      <ExposureTile summary={summary} note={summaryNote} />
      {LANES.map(({ id, name }) => {
        const metrics = summary?.lanes.find((entry) => entry.lane === id);
        if (summary && metrics?.status !== "completed") return null;
        return metrics ? <ConfusionTile key={id} lane={id} name={name} metrics={metrics} /> : <ConfusionPlaceholder key={id} lane={id} name={name} note={summaryNote ?? ""} />;
      })}
      {runs.length > 0 ? <PastRuns runs={runs} shown={summary?.run_id ?? null} onShow={onShow} className={stored ? "order-first" : undefined} /> : null}
    </div>
  );
}
