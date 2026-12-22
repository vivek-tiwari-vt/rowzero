"use client";

import type { UptimeRow } from "@/lib/charts";
import { cn } from "@/lib/cn";
import { formatAs, utcStamp } from "@/lib/format";
import { utcTime } from "@/lib/layout/lanes";
import { barState, uptimeSlots } from "@/lib/layout/uptime";
import { cssVar } from "@/lib/palette";
import { Mark } from "./Mark";
import { Plot } from "./Plot";

const MOST = 60;
const WORD = { safe: "text-safe", warn: "text-warn", critical: "text-critical", neutral: "text-muted" };

/** Each part's last checks on one time axis, newest at the right. A hollow bar was not checked, which is not the same as down. */
export function UptimeBars({ rows }: { rows: readonly UptimeRow[] }) {
  const { times, slots } = uptimeSlots(rows, MOST);
  const count = slots.flat().filter(Boolean).length;
  /** A day of hours fills the line; fewer checks do not stretch into wide blocks. */
  const axis = { maxWidth: times.length < 24 ? times.length * 14 : undefined };
  const clock = (at: string) => `${utcTime(Date.parse(at))} UTC`;

  return (
    <Plot>
      {(_, tips) => {
        let index = 0;
        return (
          <div className="flex flex-col gap-3">
            {rows.map((row, line) => (
              <div key={row.id} className="flex flex-col gap-1 md:flex-row md:items-center md:gap-4">
                <p className="flex justify-between gap-4 text-dense md:w-badge md:shrink-0 md:flex-col md:gap-0">
                  <span className="min-w-0 break-words">{row.label}</span>
                  <span className={cn("shrink-0 font-medium", WORD[row.tone])}>{row.state}</span>
                </p>
                <div className="draw-x flex h-control min-w-0 flex-1 gap-0.5 max-md:flex-none" style={axis}>
                  {slots[line].map((bar, slot) => {
                    if (!bar) return <span key={times[slot]} aria-hidden className="min-w-0 flex-1" />;
                    const { tone, said } = barState(bar.share);
                    return (
                      <Mark
                        key={bar.at}
                        index={index++}
                        count={count}
                        content={{ label: `${row.label}, ${utcStamp(bar.at)}`, rows: [{ value: said, color: tone ?? undefined }, ...(bar.share !== null && bar.share > 0 && bar.share < 1 ? [{ label: "Checks passed", value: formatAs("percent", bar.share) }] : [])] }}
                        tips={tips}
                        isInk
                        className={cn("min-w-0 flex-1 rounded-sm", tone === null && "border")}
                        style={{ background: tone === null ? undefined : cssVar(tone) }}
                      />
                    );
                  })}
                </div>
              </div>
            ))}
            {times.length ? (
              <div className="flex gap-4">
                <span aria-hidden className="w-badge shrink-0 max-md:hidden" />
                <p className="flex min-w-0 flex-1 justify-between gap-4 whitespace-nowrap text-micro text-muted" style={axis}>
                  {times.length > 1 ? <span>{clock(times[0])}</span> : null}
                  <span>{clock(times[times.length - 1])}</span>
                </p>
              </div>
            ) : null}
          </div>
        );
      }}
    </Plot>
  );
}
