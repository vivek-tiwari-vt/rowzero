import { HeatLegend } from "@/components/charts/old/HeatLegend";
import { Heatmap } from "@/components/charts/old/Heatmap";
import { Tile } from "@/components/ui/Tile";
import type { ArenaLane } from "@/lib/arena";
import { confusionShares, type ConfusionRef } from "@/lib/chartData";
import type { LaneMetrics } from "@/lib/api/types";
import { integer } from "@/lib/format";
import { LaneDot } from "./LaneDot";

/** A lane's confusion matrix: counts in cells, shaded by share of the true class. */
export function ConfusionTile({ lane, name, metrics }: { lane: ArenaLane; name: string; metrics: LaneMetrics }) {
  const grid = confusionShares(metrics.confusion);
  return (
    <Tile lead={<LaneDot lane={lane} />} title={`${name} confusion matrix`} scope={`${integer(metrics.rows)} rows`}>
      {grid ? (
        <>
          <Heatmap<ConfusionRef> grid={grid} label={`${name} confusion matrix, true class by predicted class`} rowCaption="True class" colCaption="Predicted class" />
          <HeatLegend ramp="cool" low="0%" high="100%" />
        </>
      ) : (
        <p className="text-dense text-muted">The API sent no confusion matrix for this lane.</p>
      )}
    </Tile>
  );
}

/** The frame a lane's matrix will fill, shown before the summary arrives. */
export function ConfusionPlaceholder({ lane, name, note }: { lane: ArenaLane; name: string; note: string }) {
  return (
    <Tile lead={<LaneDot lane={lane} />} title={`${name} confusion matrix`}>
      <Heatmap grid={null} frameRows={4} label={`${name} confusion matrix`} empty={note} />
    </Tile>
  );
}
