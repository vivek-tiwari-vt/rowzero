"use client";

import { CHAR, type Format, type Reference, type StripMark } from "@/lib/charts";
import { cn } from "@/lib/cn";
import { formatAs } from "@/lib/format";
import { drawWave, EACH_MAX } from "@/lib/motion";
import { clampCenter, linear } from "@/lib/scale";
import { Mark } from "./Mark";
import { Plot } from "./Plot";

/** Room for half of the strong dot at either end. */
const PAD = 8;

interface Props {
  marks: readonly StripMark[];
  domain: readonly [number, number];
  line?: Reference;
  /** Words for the low and the high end. */
  zones?: readonly [string, string];
  format?: Format;
  onPick?: (id: string) => void;
}

/** Where one order sits among all of them: quiet ticks for the rest, one strong dot, the limit as a labelled line. */
export function Strip({ marks, domain, line, zones, format = "decimal", onPick }: Props) {
  // Room above for the strong mark's name and, on its own line, the limit's.
  const middle = 52;
  const each = marks.length <= EACH_MAX;

  return (
    <Plot>
      {(width, tips) => {
        const scale = linear(domain, [PAD, width - PAD]);
        const x = (value: number) => Math.min(width - PAD, Math.max(PAD, scale(value)));
        const inside = (text: string, center: number) => clampCenter(center, Math.min(text.length * CHAR.dense, width), 0, width);
        return (
          <div className="text-dense">
            <div className="relative" style={{ height: middle + 16 }}>
              {width ? (
                <>
                  <span aria-hidden className="absolute inset-x-0 border-t border-strong" style={{ top: middle }} />
                  {line ? (
                    <span aria-hidden className="absolute border-l border-dashed border-muted" style={{ left: x(line.value), top: 36, height: 32 }}>
                      <span className="absolute -top-4 w-max -translate-x-1/2 truncate text-micro text-secondary" style={{ left: inside(line.label, x(line.value)) - x(line.value), maxWidth: width }}>
                        {line.label}
                      </span>
                    </span>
                  ) : null}
                  <div className={cn("absolute inset-0", !each && "draw-x")}>
                  {marks.map((mark, index) => {
                    const figure = formatAs(format, mark.value);
                    const name = `${mark.label} ${figure}`;
                    return (
                      <Mark
                        key={mark.id}
                        index={index}
                        count={marks.length}
                        content={{ label: mark.label, rows: [{ value: figure }] }}
                        tips={tips}
                        onPick={onPick && (() => onPick(mark.id))}
                        className={cn("absolute -translate-x-1/2", each && "draw-pop", mark.emphasis && "z-10")}
                        style={{ left: x(mark.value), top: middle - 12, width: mark.emphasis ? 16 : 8, height: 24, ...(each && drawWave(x(mark.value) / width)) }}
                      >
                        {mark.emphasis ? (
                          <>
                            <span className="absolute left-0 rounded-full bg-series-1" style={{ top: 4, width: 16, height: 16 }} />
                            <span className="absolute w-max truncate font-medium text-primary" style={{ top: -40, left: 8 + inside(name, x(mark.value)) - x(mark.value), transform: "translateX(-50%)", maxWidth: width }}>
                              {name}
                            </span>
                          </>
                        ) : (
                          <span className="absolute inset-y-1 border-l border-muted opacity-60" style={{ left: 4 }} />
                        )}
                      </Mark>
                    );
                  })}
                  </div>
                </>
              ) : null}
            </div>
            <div className="flex justify-between gap-4 text-micro text-muted">
              <span>{zones ? zones[0] : formatAs(format, domain[0])}</span>
              <span className="text-right">{zones ? zones[1] : formatAs(format, domain[1])}</span>
            </div>
          </div>
        );
      }}
    </Plot>
  );
}
