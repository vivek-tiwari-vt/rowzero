"use client";

import { useMemo } from "react";
import { HeatLegend } from "@/components/charts/old/HeatLegend";
import { Heatmap } from "@/components/charts/old/Heatmap";
import { Tile } from "@/components/ui/Tile";
import type { Decision } from "@/lib/api/types";
import { classRibbon } from "@/lib/chartData";
import { RIBBON_NAME_COLUMN } from "@/lib/overviewLayout";

interface Props {
  decisions: readonly Decision[];
  classes: readonly string[];
  safe: readonly string[];
  /** How many of the latest rows fit as columns. */
  columns: number;
  /** Rows are labelled by class name; false labels them by colour dot alone. */
  names: boolean;
  /** The header has room for the row count after the legend. */
  legendCount: boolean;
  onSelectRow: (id: string) => void;
}

/** Each class's probability for each of the latest rows. A column is one decision; clicking it selects that row. */
export function ClassRibbonTile({ decisions, classes, safe, columns, names, legendCount, onSelectRow }: Props) {
  const ribbon = useMemo(() => classRibbon(decisions, classes, safe, columns), [decisions, classes, safe, columns]);
  const shown = ribbon.grid.cols;
  const scope =
    shown > 0 ? (
      <span className="flex items-center gap-2">
        <HeatLegend inline ramp="cool" low="0%" high="100%" />
        {legendCount ? <span>{shown} rows</span> : null}
      </span>
    ) : (
      `${shown} rows`
    );
  return (
    <Tile title="Class ribbon" scope={scope} className="h-full gap-1">
      <div className="min-h-0 flex-1">
        <Heatmap
          grid={ribbon.grid}
          label={`Probability of each class for the last ${shown} rows, one column per row, oldest at the left. Classes, top to bottom: ${classes.join(", ")}.`}
          fill
          live
          tight
          showText={false}
          rowLabels={names ? "names" : "dots"}
          rowDots={ribbon.classTokens}
          labelWidth={RIBBON_NAME_COLUMN}
          empty={shown === 0 ? "Fills as rows are scored" : null}
          onSelect={(mark) => onSelectRow(mark.ref.decisionId)}
        />
      </div>
    </Tile>
  );
}
