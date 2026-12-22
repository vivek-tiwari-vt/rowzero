import type { Series } from "@/lib/charts";
import { TrendChart, type TrendProps } from "./TrendChart";

export function AreaTrend({ series, ...props }: Omit<TrendProps, "series"> & { series: Series }) {
  return <TrendChart kind="area" series={[series]} {...props} />;
}
