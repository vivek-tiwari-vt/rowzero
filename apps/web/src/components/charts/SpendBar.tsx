"use client";

import { edgeOf } from "@/lib/charts";
import { cn } from "@/lib/cn";
import { usd } from "@/lib/format";
import { centsDown, spendBar, type Spend } from "@/lib/layout/spend";
import { cssVar } from "@/lib/palette";
import { Mark } from "./Mark";
import { Plot } from "./Plot";

/** Money used against its limit, and the span it is expected to end in. Draws nothing without a limit. */
export function SpendBar({ label, ...spend }: Spend & { label: string }) {
  const bar = spendBar(spend);
  if (!bar) return null;
  const { used, limit, expected } = spend;
  const said = usd(centsDown(used), 2);
  const span = expected ? `${usd(expected.low, 2)} to ${usd(expected.high, 2)}` : null;
  const rows = [
    { label: "So far", value: said, color: "series-1" as const },
    ...(span ? [{ label: "Expected at the end", value: span }] : []),
    { label: "Limit", value: usd(limit, 2) },
  ];
  return (
    <Plot>
      {(_, tips) => (
        <Mark index={0} count={1} content={{ label, rows }} tips={tips} className="block w-full rounded-sm text-left text-dense">
          <span className="flex flex-wrap justify-between gap-x-3">
            <span className="text-secondary">
              <span className="font-medium text-primary">{said}</span> so far
            </span>
            <span className={cn(bar.isReached ? "font-medium text-primary" : "text-secondary")}>
              Limit {usd(limit, 2)}
              {bar.isReached ? " reached" : null}
            </span>
          </span>
          <span className="relative mt-1 block h-3 rounded-l-sm border-r-2 border-strong bg-subtle">
            <span className="draw-x absolute inset-0">
              <span
                className="move absolute inset-y-0 left-0 rounded-sm"
                style={{ width: bar.isReached ? "100%" : `min(${bar.used * 100}%, calc(100% - 4px))`, minWidth: used > 0 ? 2 : 0, background: cssVar("series-1") }}
              />
            </span>
          </span>
          {bar.expected && span ? (
            <>
              <span className="relative mt-1 block h-2">
                <span
                  className="move absolute inset-y-0 border-x-2 border-b-2"
                  style={{ left: `min(${bar.expected.from * 100}%, calc(100% - 4px))`, width: `${(bar.expected.to - bar.expected.from) * 100}%`, minWidth: 4, borderColor: edgeOf("series-1") }}
                />
              </span>
              <span className="mt-1 block text-secondary">
                Expected to end between {usd(expected!.low, 2)} and {usd(expected!.high, 2)}
              </span>
            </>
          ) : null}
        </Mark>
      )}
    </Plot>
  );
}
