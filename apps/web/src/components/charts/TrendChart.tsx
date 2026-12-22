"use client";

import { CHART_HEIGHT, type ChartBase, type Reference, type Series } from "@/lib/charts";
import type { PlacedMoment } from "@/lib/layout/moments";
import type { Reading } from "@/lib/stretch";
import type { TrendData } from "@/lib/trendLayout";
import { Plot } from "./Plot";
import { TrendLegend } from "./TrendLegend";
import { TrendSurface } from "./TrendSurface";

export interface TrendProps extends ChartBase {
  labels: readonly string[];
  series: readonly Series[];
  reference?: Reference;
  reading?: Reading;
  moments?: readonly PlacedMoment[];
  /** `onPick` receives the label of the point. */
  onPick?: (id: string) => void;
}

/** The one drawing behind LineTrend, AreaTrend and StackedAreas. */
export function TrendChart(props: TrendProps & Pick<TrendData, "kind" | "range">) {
  const height = props.height ?? CHART_HEIGHT.mid;
  return (
    <Plot>
      {(width, tips) => (
        <div className="trend">
          <TrendSurface {...props} tips={tips} width={width} height={height} />
          {/* The reading above already names every line beside its figure. */}
          {props.reading && props.series.length > 1 && !props.range ? null : <TrendLegend {...props} />}
        </div>
      )}
    </Plot>
  );
}
