"use client";

import { useMemo } from "react";
import { AreaTrend } from "@/components/charts/old/AreaTrend";
import { Tile } from "@/components/ui/Tile";
import type { Decision } from "@/lib/api/types";
import { valueAtRiskSeries, type RiskPoint } from "@/lib/chartData";
import { usd } from "@/lib/format";
import { rowsScope } from "@/lib/overviewLayout";

const WINDOW = 48;
/** The tile body in the 216 px band: the band less its 16 px padding, the tile's hairlines and padding, its header and the gap under it. */
const BODY = 140;
const SERIES = [{ key: "valueAtRisk", name: "Value at risk", token: "accent-text" }] as const;

/** `value_at_risk_usd` of the latest rows, oldest to newest; a marker sits on every row that has a rescue, coloured by its state. */
export function ValueAtRiskTile({ decisions, longScope }: { decisions: readonly Decision[]; longScope: boolean }) {
  const points = useMemo(() => valueAtRiskSeries(decisions, WINDOW), [decisions]);
  return (
    <Tile title="Value at risk" scope={rowsScope(points.length, longScope)} className="h-full gap-1">
      <AreaTrend<RiskPoint>
        rows={points}
        xKey="index"
        series={SERIES}
        format={usd}
        titleOf={(row) => row.label}
        extraRows={(row) => [{ label: "State", value: row.stateLabel }]}
        markerToken={(row) => row.marker}
        label={`Value at risk of the last ${points.length} rows, oldest at the left. A marker sits on each row with a rescue, coloured by its state.`}
        xCaption="Row"
        height={BODY}
        live
        empty={points.length === 0 ? "Fills as rows are scored" : null}
      />
    </Tile>
  );
}
