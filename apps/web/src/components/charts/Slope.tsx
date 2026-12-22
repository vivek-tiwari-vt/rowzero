"use client";

import { useId } from "react";
import type { Format, SlopeRow } from "@/lib/charts";
import { cn } from "@/lib/cn";
import { slopeWords } from "@/lib/layout/figures";
import { spread } from "@/lib/layout/spread";
import { cssVar } from "@/lib/palette";
import { linear } from "@/lib/scale";
import { Mark } from "./Mark";
import { Plot } from "./Plot";
import { Swatch } from "./Swatch";

const HEAD = 24;
const GAP = 18;
const CHAR = 7;

interface Props {
  rows: readonly SlopeRow[];
  beforeLabel: string;
  afterLabel: string;
  format?: Format;
  height?: number;
  onPick?: (id: string) => void;
}

/** Before on the left, after on the right, one line each. Names are spread so they never touch. */
export function Slope({ rows, beforeLabel, afterLabel, format = "decimal", height, onPick }: Props) {
  const id = useId();
  const tall = Math.max(height ?? 220, HEAD + 16 + rows.length * GAP);
  const known = rows.flatMap((row) => [row.before, row.after].filter((value): value is number => value !== null));
  const y = linear(known.length ? [Math.min(...known), Math.max(...known)] : [0, 0], [tall - 12, HEAD + 8]);
  // A row measured on one side only is named level with that side.
  const wanted = (side: "before" | "after") =>
    rows.map((row) => {
      const value = row[side] ?? row.before ?? row.after;
      return value === null ? tall - 12 : y(value);
    });
  const lefts = spread(wanted("before"), GAP, HEAD + 8, tall - 8);
  const rights = spread(wanted("after"), GAP, HEAD + 8, tall - 8);
  const words = rows.map((row) => slopeWords(row, format));
  const longest = (texts: readonly string[]) => CHAR * Math.max(0, ...texts.map((text) => text.length));

  return (
    <Plot height={tall}>
      {(width, tips) => {
        if (!width) return null;
        const left = Math.min(width * 0.42, Math.max(longest([beforeLabel]), 16 + longest(rows.map((row, i) => `${row.label} ${words[i].before ?? ""}`))));
        const right = Math.min(width * 0.42, Math.max(longest([afterLabel]), 12 + longest(words.map((word) => word.end))));
        const from = left + 12;
        const to = Math.max(from, width - right - 12);
        return (
          <div className="relative text-dense" style={{ height: tall }}>
            <span className="absolute left-0 top-0 truncate text-right text-micro text-muted" style={{ width: from }}>
              {beforeLabel}
            </span>
            <span className="absolute top-0 truncate text-micro text-muted" style={{ left: to, width: Math.max(0, width - to) }}>
              {afterLabel}
            </span>
            <svg width={width} height={tall} aria-hidden className="draw-x absolute inset-0">
              {rows.map((row, index) => {
                const color = cssVar(row.color ?? "series-1");
                const { onPointerMove, onPointerLeave } = tips.bind(`${id}${row.id}`);
                return (
                  <g key={row.id} onPointerMove={onPointerMove} onPointerLeave={onPointerLeave} onClick={onPick && (() => onPick(row.id))} className={cn(onPick && "cursor-pointer")}>
                    {row.before !== null && row.after !== null ? (
                      <>
                        <line x1={from} x2={to} y1={y(row.before)} y2={y(row.after)} stroke={color} strokeWidth={2} />
                        <line x1={from} x2={to} y1={y(row.before)} y2={y(row.after)} stroke="transparent" strokeWidth={12} />
                      </>
                    ) : null}
                    {/* A hairline from a dot to its words, which had to move to make room. */}
                    {row.before !== null && Math.abs(lefts[index] - y(row.before)) > 1 ? <line x1={left + 2} y1={lefts[index]} x2={from - 4} y2={y(row.before)} stroke="var(--border-strong)" /> : null}
                    {row.after !== null && Math.abs(rights[index] - y(row.after)) > 1 ? <line x1={to + 4} y1={y(row.after)} x2={width - right - 2} y2={rights[index]} stroke="var(--border-strong)" /> : null}
                    {row.before !== null ? <circle cx={from} cy={y(row.before)} r={4} fill={color} stroke="var(--bg-panel)" strokeWidth={2} /> : null}
                    {row.after !== null ? <circle cx={to} cy={y(row.after)} r={4} fill={color} stroke="var(--bg-panel)" strokeWidth={2} /> : null}
                  </g>
                );
              })}
            </svg>
            {rows.map((row, index) => (
              <div key={row.id}>
                <Mark
                  index={index}
                  count={rows.length}
                  content={{
                    label: row.label,
                    rows: [
                      { label: beforeLabel, value: words[index].before ?? "not measured" },
                      { label: afterLabel, value: words[index].after ?? "not measured", color: row.color ?? "series-1" },
                      ...(words[index].change ? [{ value: words[index].change }] : []),
                    ],
                  }}
                  tips={tips}
                  tipId={`${id}${row.id}`}
                  onPick={onPick && (() => onPick(row.id))}
                  className="absolute left-0 flex -translate-y-1/2 items-center justify-end gap-1 whitespace-nowrap rounded-sm text-secondary"
                  style={{ top: lefts[index], width: left }}
                >
                  <Swatch color={row.color ?? "series-1"} />
                  <span className="min-w-0 truncate">{row.label}</span>
                  <span className="shrink-0 font-medium text-primary">{words[index].before}</span>
                </Mark>
                <span aria-hidden className="absolute right-0 flex -translate-y-1/2 items-center gap-1 text-muted" style={{ top: rights[index], width: right }}>
                  <Swatch color={row.color ?? "series-1"} />
                  <span className="min-w-0 truncate">
                    {words[index].after === null ? (
                      words[index].end
                    ) : (
                      <>
                        <span className="font-medium text-primary">{words[index].after}</span>
                        {words[index].end.slice(words[index].after.length)}
                      </>
                    )}
                  </span>
                </span>
              </div>
            ))}
          </div>
        );
      }}
    </Plot>
  );
}
