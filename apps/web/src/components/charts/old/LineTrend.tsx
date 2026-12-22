"use client";

import { Trend, type TrendProps, type TrendRow } from "./Trend";

/** Lines over a shared x: legend row, direct end labels (up to four series), a labelled vertical reference line, markers on measured points. */
export function LineTrend<T extends TrendRow>(props: Omit<TrendProps<T>, "fill">) {
  return <Trend {...props} fill={false} markers={props.markers ?? "measured"} />;
}
