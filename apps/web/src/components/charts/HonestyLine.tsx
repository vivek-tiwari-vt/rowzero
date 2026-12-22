"use client";

import { CHART_HEIGHT, edgeOf, type HonestyPoint } from "@/lib/charts";
import { cn } from "@/lib/cn";
import { formatAs } from "@/lib/format";
import { drawWave } from "@/lib/motion";
import { linear, squareRoot } from "@/lib/scale";
import { Mark } from "./Mark";
import { MorphPath } from "./MorphPath";
import { Plot } from "./Plot";

const LEFT = 40;
const TOP = 32;
const BOTTOM = 40;
/** Half of "100%", which is centred under the last mark. */
const RIGHT = 16;
const TICKS = [0, 0.25, 0.5, 0.75, 1];

/** How sure it said it was against how often it was right. Both are fractions of 1. */
export function HonestyLine({ points, height = CHART_HEIGHT.mid, chosen = -1, onPick }: { points: readonly HonestyPoint[]; height?: number; chosen?: number; onPick?: (index: number) => void }) {
  const known = points.filter((point): point is HonestyPoint & { was: number } => point.was !== null && point.count > 0).sort((a, b) => a.said - b.said);
  const radius = squareRoot([0, Math.max(0, ...known.map((point) => point.count))], [0, 10]);

  return (
    <Plot height={height}>
      {(width, tips) => {
        if (!width) return null;
        const x = linear([0, 1], [LEFT, width - RIGHT]);
        const y = linear([0, 1], [height - BOTTOM, TOP]);
        // Ranges with nothing measured stay as nulls, so the line and the shade break there.
        const said = [...points].sort((a, b) => a.said - b.said);
        const was = said.map((point) => (point.was === null || !point.count ? null : { x: x(point.said), y: y(point.was) }));
        const perfect = said.map((point) => ({ x: x(point.said), y: y(point.said) }));
        return (
          <div className="relative text-micro text-muted" style={{ height }}>
            <svg width={width} height={height} aria-hidden className="block">
              {TICKS.map((tick) => (
                <g key={tick}>
                  <line x1={LEFT} x2={width - RIGHT} y1={y(tick)} y2={y(tick)} stroke={tick === 0 ? "var(--border-strong)" : "var(--border-subtle)"} shapeRendering="crispEdges" />
                  <text x={LEFT - 8} y={y(tick) + 4} textAnchor="end" fill="var(--text-muted)">
                    {formatAs("percent", tick)}
                  </text>
                  <text x={x(tick)} y={height - BOTTOM + 16} textAnchor="middle" fill="var(--text-muted)">
                    {formatAs("percent", tick)}
                  </text>
                </g>
              ))}
              <text x={0} y={12} fill="var(--text-secondary)">
                How often it was right
              </text>
              <text x={width} y={height - 4} textAnchor="end" fill="var(--text-secondary)">
                How sure it said it was
              </text>
              <line x1={x(0)} y1={y(0)} x2={x(1)} y2={y(1)} stroke="var(--text-muted)" strokeDasharray="4 4" />
              {/* Above the plot, where no line can run through it. */}
              <text x={width} y={12} textAnchor="end" fill="var(--text-muted)">
                Dashed: perfectly honest
              </text>
              {known.length ? (
                <g className="draw-x">
                  <MorphPath top={was} bottom={perfect} width={width} fill="var(--series-1)" fillOpacity={0.16} />
                  <MorphPath top={was} width={width} fill="none" stroke={edgeOf("series-1")} strokeWidth={2} strokeLinejoin="round" />
                </g>
              ) : null}
            </svg>
            {known.map((point, index) => {
              const size = 2 * Math.max(4, radius(point.count));
              const label = `Said ${formatAs("percent", point.said)}`;
              return (
                <Mark
                  // The bin's place: what was measured in it moves with every order.
                  key={points.indexOf(point)}
                  index={index}
                  count={known.length}
                  content={{ label, rows: [{ label: "Right", value: formatAs("percent", point.was), color: "series-1" }, { label: "Times", value: formatAs("count", point.count) }] }}
                  tips={tips}
                  onPick={onPick && (() => onPick(points.indexOf(point)))}
                  className={cn("hit-dot move draw-pop absolute -translate-x-1/2 -translate-y-1/2 rounded-full bg-series-1", chosen >= 0 && chosen !== points.indexOf(point) && "opacity-30")}
                  style={{ left: x(point.said), top: y(point.was), width: size, height: size, boxShadow: "0 0 0 2px var(--bg-panel)", ...drawWave(point.said) }}
                />
              );
            })}
          </div>
        );
      }}
    </Plot>
  );
}
