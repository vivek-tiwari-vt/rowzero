"use client";

import { useMemo } from "react";
import { HeatLegend } from "@/components/charts/old/HeatLegend";
import { Heatmap } from "@/components/charts/old/Heatmap";
import { Tile } from "@/components/ui/Tile";
import type { Decision } from "@/lib/api/types";
import { riskMap, type ReferenceLine } from "@/lib/chartData";
import { compact, integer } from "@/lib/format";
import { confidenceColLabels, oodRowLabels } from "@/lib/riskLabels";

interface Props {
  decisions: readonly Decision[];
  oodThreshold: number;
  selectedId: string | null;
  /** The header has room for the row count after the legend. */
  legendCount: boolean;
  /** Selects the newest row of a cell. */
  onSelectRow: (id: string) => void;
}

/** Value at risk by top class probability and OOD score: the cell's colour is the summed `value_at_risk_usd` of its rows. */
export function RiskMapTile({ decisions, oodThreshold, selectedId, legendCount, onSelectRow }: Props) {
  const map = useMemo(() => riskMap(decisions, oodThreshold, selectedId), [decisions, oodThreshold, selectedId]);
  const grid = useMemo(() => ({ ...map.grid, rowLabels: oodRowLabels(), colLabels: confidenceColLabels() }), [map.grid]);
  const lines = useMemo<ReferenceLine[]>(() => map.referenceLines.map((line) => ({ ...line, label: line.label.replace(/^\D+/, "") })), [map.referenceLines]);
  const scored = decisions.length - map.skipped;
  const scope =
    scored > 0 ? (
      <span className="flex items-center gap-2">
        <HeatLegend inline ramp="heat" low="$0" high={`$${compact(map.domain[1])}`} />
        {legendCount ? <span>{integer(scored)} rows</span> : null}
      </span>
    ) : (
      `${integer(scored)} rows`
    );
  return (
    <Tile title="Risk map" scope={scope} className="h-full gap-1">
      <div className="min-h-0 flex-1">
        <Heatmap
          grid={grid}
          label="Value at risk by top class probability in percent, across, and OOD score, down. Dashed lines mark the watch level and the policy's OOD threshold."
          fill
          live
          showText={false}
          referenceLines={lines}
          rowCaption="Drift score"
          colCaption="Confidence"
          thin
          empty={scored === 0 ? "Fills as rows are scored" : null}
          onSelect={(mark) => {
            if (mark.ref.newestId) onSelectRow(mark.ref.newestId);
          }}
        />
      </div>
    </Tile>
  );
}
