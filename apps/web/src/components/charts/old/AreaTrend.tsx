"use client";

import { Trend, type TrendProps, type TrendRow } from "./Trend";

/** The same chart with a gradient from the series colour to transparent under each line. Markers only where `markerToken` gives one. */
export function AreaTrend<T extends TrendRow>(props: Omit<TrendProps<T>, "fill">) {
  return <Trend {...props} fill />;
}
