"use client";

import { CHAR, edgeOf, type ChartBase, type RangeData } from "@/lib/charts";
import { formatAs } from "@/lib/format";
import { clampCenter, linear } from "@/lib/scale";
import { Mark } from "./Mark";
import { Plot } from "./Plot";

/** Room for the ring of an actual value that sits on an end. */
const PAD = 8;
/** The line height of the words. */
const LINE = 19;

/** A forecast: the span from low to high, the likely value, and what really happened. */
export function RangeBar({ data, format, height, onPick }: ChartBase & { data: RangeData }) {
  const { low, likely, high, actual } = data;
  const said = (value: number | null) => formatAs(format, value);
  const ends = [low, high, ...(typeof actual === "number" ? [actual] : [])];
  const rows = [
    { label: "Low", value: said(low) },
    { label: "Likely", value: said(likely), color: "series-1" as const },
    { label: "High", value: said(high) },
    ...(actual === undefined ? [] : [{ label: "Actual", value: said(actual) }]),
  ];
  // Top to bottom: the actual value over its ring, the likely value, the bar, its ends. Each has its own line,
  // kept even with no actual value, so ranges beside each other match.
  const tall = Math.max(height ?? 0, LINE + 72);
  const middle = LINE + (tall - LINE) / 2;

  return (
    <Plot>
      {(width, tips) => {
        const x = linear([Math.min(...ends), Math.max(...ends)], [PAD, width - PAD]);
        const inside = (text: string, center: number) => clampCenter(center, text.length * CHAR.dense, 0, width);
        const likelyText = `Likely ${said(likely)}`;
        const actualText = `Actual ${said(actual ?? null)}`;
        const lowText = `Low ${said(low)}`;
        const highText = `High ${said(high)}`;
        const underEnds = x(high) - x(low) >= (lowText.length + highText.length) * CHAR.dense + 8;
        const bothText = `${lowText}, high ${said(high)}`;
        return (
          <Mark index={0} count={1} content={{ label: "Forecast", rows }} tips={tips} onPick={onPick && (() => onPick("range"))} className="block w-full rounded-sm text-left">
            <svg width="100%" height={tall} aria-hidden className="block text-dense">
              {width ? (
                <>
                  {actual === undefined ? null : (
                    <text x={inside(actualText, typeof actual === "number" ? x(actual) : width / 2)} y={middle - 20 - LINE} textAnchor="middle" fill="var(--text-primary)" className="font-medium">
                      {actualText}
                    </text>
                  )}
                  <text x={inside(likelyText, x(likely))} y={middle - 20} textAnchor="middle" fill="var(--text-secondary)">
                    {likelyText}
                  </text>
                  <g className="draw-x">
                    <rect className="move fill-series-1" x={x(low)} y={middle - 6} width={Math.max(2, x(high) - x(low))} height={12} rx={4} fillOpacity={0.24} stroke={edgeOf("series-1")} strokeWidth={2} />
                    <rect className="move fill-series-1" x={x(likely) - 2} y={middle - 11} width={4} height={22} rx={2} />
                    {typeof actual === "number" ? <circle className="move" cx={x(actual)} cy={middle} r={6} fill="none" stroke="var(--text-primary)" strokeWidth={2} /> : null}
                  </g>
                  {underEnds ? (
                    <>
                      <text x={x(low)} y={middle + 28} fill="var(--text-muted)">
                        {lowText}
                      </text>
                      <text x={x(high)} y={middle + 28} textAnchor="end" fill="var(--text-muted)">
                        {highText}
                      </text>
                    </>
                  ) : (
                    <text x={inside(bothText, (x(low) + x(high)) / 2)} y={middle + 28} textAnchor="middle" fill="var(--text-muted)">
                      {bothText}
                    </text>
                  )}
                </>
              ) : null}
            </svg>
          </Mark>
        );
      }}
    </Plot>
  );
}
