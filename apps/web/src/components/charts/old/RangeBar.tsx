"use client";

import type { ForecastRange } from "@/lib/chartData";
import { cssVar } from "@/lib/palette";
import { A11yTable } from "./A11yTable";
import { ChartShell } from "./ChartShell";
import { ChartTooltip } from "./ChartTooltip";
import { useHoverTip } from "./useHoverTip";

interface Props {
  range: ForecastRange | null;
  format: (value: number) => string;
  label: string;
  token?: string;
  empty?: string | null;
}

/** The forecast range from its lowest to its highest quantile, a tick at the median, the end figures written under it. */
export function RangeBar({ range, format, label, token = "cool-5", empty = "No forecast for this row" }: Props) {
  const { ref, state, bind } = useHoverTip();
  const median = range?.median ?? null;
  const at = range && median && range.high.value > range.low.value ? (median.value - range.low.value) / (range.high.value - range.low.value) : null;
  const tip = range
    ? {
        title: label,
        rows: [
          { label: range.low.key, value: format(range.low.value) },
          ...(median ? [{ label: median.key, value: format(median.value) }] : []),
          { label: range.high.key, value: format(range.high.value) },
        ],
      }
    : null;

  return (
    <ChartShell
      label={label}
      empty={range ? null : empty}
      height={48}
      table={
        range ? (
          <A11yTable caption={label} head={["Quantile", "Value"]} rows={[[range.low.key, format(range.low.value)], ...(median ? [[median.key, format(median.value)]] : []), [range.high.key, format(range.high.value)]]} />
        ) : null
      }
    >
      {range && tip ? (
        <div ref={ref} className="relative flex flex-col gap-1" {...bind(tip)}>
          <div className="relative h-4 rounded-sm bg-subtle">
            <span className="absolute inset-0 rounded-sm" style={{ background: cssVar(token) }} />
            {at === null ? null : <span className="absolute -inset-y-0.5 w-0.5 rounded-sm" style={{ left: `${at * 100}%`, background: cssVar("text-primary") }} />}
          </div>
          <div className="num flex justify-between text-dense text-primary">
            <span>
              <span className="text-micro text-muted">{range.low.key} </span>
              {format(range.low.value)}
            </span>
            {median ? (
              <span>
                <span className="text-micro text-muted">{median.key} </span>
                {format(median.value)}
              </span>
            ) : null}
            <span>
              <span className="text-micro text-muted">{range.high.key} </span>
              {format(range.high.value)}
            </span>
          </div>
          <ChartTooltip state={state} />
        </div>
      ) : null}
    </ChartShell>
  );
}
