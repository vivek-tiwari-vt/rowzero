"use client";

import { useState } from "react";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Note } from "@/components/ui/Note";
import { useArenaRun } from "@/hooks/useArenaRun";
import { useGuideMark } from "@/hooks/useGuideMark";
import { utcStamp } from "@/lib/format";
import { LANES, laneView, winnerLane } from "@/lib/arena";
import { useWorkspace } from "@/state/workspace";
import { ArenaCharts } from "./ArenaCharts";
import { ArenaControls } from "./ArenaControls";
import { LaneTile } from "./LaneTile";

/** `/arena`: does RowZero beat the baselines on few labels. Results stay until the next run. */
export function Arena() {
  const { activeSlug, detail } = useWorkspace();
  const { state, error, running, runs, run, stop, show } = useArenaRun(activeSlug);
  const mark = useGuideMark<HTMLDivElement>("arena");
  const [anchors, setAnchors] = useState(8);
  const [zeroDay, setZeroDay] = useState(true);
  const winner = winnerLane(state.summary);

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <ArenaControls
        workspace={detail?.name ?? null}
        anchors={anchors}
        onAnchors={setAnchors}
        zeroDay={zeroDay}
        onZeroDay={setZeroDay}
        running={running}
        onRun={() => void run({ anchor_count: anchors, include_zero_day: zeroDay })}
        onStop={stop}
      />
      <div className="min-h-0 flex-1 overflow-y-auto bg-canvas p-4">
        <div className="flex flex-col gap-4">
          {error ? <ErrorNote error={error} /> : null}
          {state.error ? (
            <Note tone="critical" title="The benchmark stopped" role="alert">
              {state.error}
            </Note>
          ) : null}
          {state.storedAt ? <p className="text-dense text-secondary">Showing the run from {utcStamp(state.storedAt)}</p> : null}
          <div {...mark} className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {LANES.map(({ id, name, description }) => (
              <LaneTile key={id} lane={id} name={name} description={description} view={laneView(state, id)} best={winner === id} />
            ))}
          </div>
          <ArenaCharts state={state} runs={runs} onShow={show} />
        </div>
      </div>
    </div>
  );
}
