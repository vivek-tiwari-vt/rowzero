import type { Range } from "@/lib/trendLayout";
import { TrendChart, type TrendProps } from "./TrendChart";

/** `range` draws a soft band between a low and a high value at each point. */
export function LineTrend(props: TrendProps & { range?: Range }) {
  return <TrendChart kind="line" {...props} />;
}
