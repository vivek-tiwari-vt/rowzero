import { cn } from "@/lib/cn";
import { namesFit, type TrendData } from "@/lib/trendLayout";
import { Legend } from "./Legend";

/**
 * A legend row for what the line ends cannot name: series whose names do not fit, and the band. Whether the chart is
 * wide enough for names is left to a container query, so the first paint is already right.
 */
export function TrendLegend({ series, labels, range }: Pick<TrendData, "series" | "labels" | "range">) {
  if (!labels.length || (series.length < 2 && !range)) return null;
  const named = !range && namesFit(series);
  const items = series.map((entry) => ({ label: entry.label, color: entry.color, mark: entry.dashed ? ("dashed" as const) : ("line" as const) }));
  return (
    <div className={cn("pt-2", named && "trend-legend")}>
      <Legend items={range ? [...items, { label: range.label, color: series[0]?.color ?? "series-1", mark: "band" as const }] : items} />
    </div>
  );
}
