"use client";

import { useState } from "react";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Note } from "@/components/ui/Note";
import { useArenaRun } from "@/hooks/useArenaRun";
import { chartRows, hasProgress, laneFigures, LANES, laneView, rowTotal, score } from "@/lib/arena";
import { ms, usd } from "@/lib/format";
import { useWorkspace } from "@/state/workspace";
import { ArenaControls } from "./ArenaControls";
import { LaneBars } from "./LaneBars";
import { LaneLines } from "./LaneLines";
import { LaneRow } from "./LaneRow";

/** `/arena`: does RowZero beat the baselines on few labels. Results stay until the next run. */
export function Arena() {
  const { activeSlug, detail } = useWorkspace();
  const { state, error, running, run, stop } = useArenaRun(activeSlug);
  const [anchors, setAnchors] = useState(8);
  const [zeroDay, setZeroDay] = useState(true);

  const start = () => void run({ anchor_count: anchors, include_zero_day: zeroDay });
  const shown = state.status !== "idle";
  const total = rowTotal(state);
  const zeroDayStart = state.summary?.zero_day_start ?? null;
  const latency = laneFigures(state.summary, "p95_latency_ms");
  const cost = laneFigures(state.summary, "cost_per_10k_usd");

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <ArenaControls
        workspace={detail?.name ?? null}
        anchors={anchors}
        onAnchors={setAnchors}
        zeroDay={zeroDay}
        onZeroDay={setZeroDay}
        running={running}
        onRun={start}
        onStop={stop}
      />
      <div className="min-h-0 flex-1 overflow-y-auto bg-canvas p-4">
        <div className="flex flex-col gap-6">
          {error ? <ErrorNote error={error} /> : null}
          {state.error ? (
            <Note tone="critical" title="The benchmark stopped" role="alert">
              {state.error}
            </Note>
          ) : null}
          <ul>
            {LANES.map(({ id, name, description }) => {
              const view = laneView(state, id);
              const detailText = view.kind === "skipped" ? view.detail : view.kind === "done" ? view.metrics.detail : description;
              return <LaneRow key={id} name={name} view={view} detail={detailText} />;
            })}
          </ul>
          {!shown ? (
            <EmptyState message="Choose an anchor budget, then select Run benchmark to compare the three lanes on the same held-out rows." />
          ) : hasProgress(state) ? (
            <div className="grid gap-6 lg:grid-cols-2">
              <LaneLines title="Rolling Macro-F1 over the test rows" rows={chartRows(state.points, "macroF1")} total={total} zeroDayStart={zeroDayStart} domain={[0, 1]} format={score} />
              <LaneLines title="Cumulative net dollars saved" rows={chartRows(state.points, "net")} total={total} zeroDayStart={zeroDayStart} domain={undefined} format={(value) => usd(value)} />
              <LaneBars title="P95 latency per row" values={latency} format={ms} missing="not measured" />
              <LaneBars title="Cost per 10,000 decisions" values={cost} format={(value) => usd(value, 2)} missing="not configured" none="The API has no Spot, On-Demand or token prices configured, so cost per 10,000 decisions is not computed." />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
