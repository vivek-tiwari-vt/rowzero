"use client";

import { CHART_HEIGHT, type ChartBase, type Reference, type Series } from "@/lib/charts";
import type { TrendData } from "@/lib/trendLayout";
import { Plot } from "./Plot";
import { TrendLegend } from "./TrendLegend";
import { TrendSurface } from "./TrendSurface";

export interface TrendProps extends ChartBase {
  labels: readonly string[];
  series: readonly Series[];
  reference?: Reference;
  /** `onPick` receives the label of the point. */
  onPick?: (id: string) => void;
}

/** The one drawing behind LineTrend, AreaTrend and StackedAreas. */
export function TrendChart(props: TrendProps & Pick<TrendData, "kind" | "range">) {
  const height = props.height ?? CHART_HEIGHT.mid;
  return (
    <Plot>
      {(width) => (
        <div className="trend">
          <div className="relative" style={{ height }}>
            <TrendSurface {...props} width={width} height={height} />
          </div>
          <TrendLegend {...props} />
        </div>
      )}
    </Plot>
  );
}
