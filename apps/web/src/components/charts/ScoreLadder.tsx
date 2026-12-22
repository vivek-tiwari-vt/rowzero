"use client";

import { motion } from "motion/react";
import { CHAR, type Format, type LadderRow, type Reference } from "@/lib/charts";
import { formatAs } from "@/lib/format";
import { SLIDE } from "@/lib/motion";
import { cssVar } from "@/lib/palette";
import { linear } from "@/lib/scale";
import { Mark } from "./Mark";
import { Plot } from "./Plot";

interface Props {
  rows: readonly LadderRow[];
  domain: readonly [number, number];
  line?: Reference;
  format?: Format;
  onPick?: (id: string) => void;
}

/** One row per model, best first: the span it could score, the score, and which one is live or picked. */
export function ScoreLadder({ rows, domain, line, format = "score", onPick }: Props) {
  const scale = linear(domain, [0, 100]);
  const x = (value: number) => Math.min(100, Math.max(0, scale(value)));
  const ranked = [...rows].sort((a, b) => b.value - a.value);
  const labelWidth = Math.ceil(CHAR.dense * Math.max(0, ...rows.map((row) => row.label.length)));

  return (
    <Plot>
      {(_, tips) => (
        <div className="-mx-1 flex flex-col">
          {ranked.map((row, index) => {
            const words = [row.isLive && "live", row.isPicked && "picked"].filter(Boolean).join(", ");
            const color = row.color ?? "series-1";
            const figure = formatAs(format, row.value);
            const range = `${formatAs(format, row.low)} to ${formatAs(format, row.high)}`;
            return (
              <motion.div key={row.id} layout="position" transition={SLIDE}>
                <Mark
                  index={index}
                  count={ranked.length}
                  content={{ label: words ? `${row.label}, ${words}` : row.label, rows: [{ label: "Score", value: figure, color }, { label: "Low to high", value: range }, ...(row.note ? [{ value: row.note, isNote: true }] : [])] }}
                  tips={tips}
                  onPick={onPick && (() => onPick(row.id))}
                  className="flex w-full items-stretch gap-3 rounded-sm px-1 text-left text-dense hover:bg-subtle"
                  style={{ minHeight: 40 }}
                >
                  <span className="flex shrink-0 flex-col justify-center break-words" style={{ width: `min(36%, ${labelWidth}px)`, minWidth: 64 }}>
                    <span className="line-clamp-2 text-secondary">{row.label}</span>
                    {words ? <span className="text-micro font-medium text-accent-text">{words}</span> : null}
                  </span>
                  <span className="relative min-w-0 flex-1">
                    {line ? <span className="absolute inset-y-0 border-l border-dashed border-muted" style={{ left: `${x(line.value)}%` }} /> : null}
                    <span className="draw-x absolute inset-0">
                      <span className="move absolute border-t border-muted" style={{ top: "50%", left: `${x(row.low)}%`, width: `${Math.max(0, x(row.high) - x(row.low))}%` }} />
                      {[row.low, row.high].map((end, which) => (
                        <span key={which} className="move absolute h-2 border-l border-muted" style={{ top: "calc(50% - 4px)", left: `${x(end)}%` }} />
                      ))}
                      <span className="move absolute -translate-x-1/2 rounded-full" style={{ top: "calc(50% - 5px)", left: `${x(row.value)}%`, width: 10, height: 10, background: cssVar(color) }} />
                    </span>
                  </span>
                  <span className="shrink-0 self-center text-right font-medium" style={{ width: 48 }}>
                    {figure}
                  </span>
                </Mark>
              </motion.div>
            );
          })}
          <p className="flex justify-between gap-4 px-1 pt-1 text-micro text-muted">
            <span>Scale {formatAs(format, domain[0])} to {formatAs(format, domain[1])}</span>
            {line ? (
              <span className="text-right">
                Dashed line: {line.label}, {formatAs(format, line.value)}
              </span>
            ) : null}
          </p>
        </div>
      )}
    </Plot>
  );
}
