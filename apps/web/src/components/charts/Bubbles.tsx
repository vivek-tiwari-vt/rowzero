"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { CHART_HEIGHT, edgeOf, type Bubble, type Format } from "@/lib/charts";
import { cn } from "@/lib/cn";
import { formatAs, formatTicks } from "@/lib/format";
import { inBox, shownBubbles, toggled } from "@/lib/layout/bubbles";
import { drawWave, EACH_MAX } from "@/lib/motion";
import { cssVar } from "@/lib/palette";
import { fitLabels, linear, niceScale, squareRoot } from "@/lib/scale";
import { Mark } from "./Mark";
import { Plot } from "./Plot";

/** A row of words the dots never reach, added above and below the plot when its corners are named. */
const CORNER_ROW = 16;
const RIGHT = 12;
const CHAR = 7;
const MOST_RADIUS = 16;

interface Props {
  points: readonly Bubble[];
  xLabel: string;
  yLabel: string;
  /** What a dot's area stands for. */
  sizeLabel: string;
  sizeFormat: Format;
  xFormat: Format;
  yFormat: Format;
  xLine?: number;
  yLine?: number;
  /** What each corner means, clockwise from the top left. Shown when lines are given. */
  corners?: readonly [string, string, string, string];
  height?: number;
  onPick?: (id: string) => void;
  /** Dragging a box gives the ids inside it, a click beside every dot gives null. */
  onBox?: (ids: string[] | null) => void;
  /** When given, the other dots are dimmed. */
  chosen?: ReadonlySet<string>;
}

type Spot = { x: number; y: number };

const spotIn = (event: PointerEvent<HTMLElement>): Spot => {
  const box = event.currentTarget.getBoundingClientRect();
  return { x: event.clientX - box.left, y: event.clientY - box.top };
};

/** One dot per thing: two measures for its place, a third for its area. At most 300, the largest ones. */
export function Bubbles({ points, xLabel, yLabel, sizeLabel, sizeFormat, xFormat, yFormat, xLine, yLine, corners, height = CHART_HEIGHT.high, onPick, onBox, chosen }: Props) {
  const shown = shownBubbles(points);
  const each = shown.length <= EACH_MAX;
  const named = corners && (xLine !== undefined || yLine !== undefined) ? corners : null;
  const TOP = named ? 24 + CORNER_ROW : 24;
  const BOTTOM = named ? 40 + CORNER_ROW : 40;
  const xs = niceScale([...shown.map((point) => point.x), xLine], { zero: true });
  const ys = niceScale([...shown.map((point) => point.y), yLine], { zero: true });
  const xTexts = formatTicks(xFormat, xs.ticks);
  const yTexts = formatTicks(yFormat, ys.ticks);
  const left = 12 + CHAR * Math.max(...yTexts.map((text) => text.length));
  const biggest = Math.max(0, ...shown.map((point) => point.size));
  // A crowd gets smaller dots, so 300 of them stay apart.
  const radius = squareRoot([0, biggest], [0, MOST_RADIUS * Math.min(1, Math.sqrt(60 / Math.max(1, shown.length)))]);
  const start = useRef<Spot | null>(null);
  const [drag, setDrag] = useState<{ from: Spot; to: Spot } | null>(null);

  return (
    <Plot height={height}>
      {(width, tips) => {
        if (!width) return null;
        const x = linear(xs.domain, [left + MOST_RADIUS, width - RIGHT - MOST_RADIUS]);
        const y = linear(ys.domain, [height - BOTTOM - MOST_RADIUS, TOP + MOST_RADIUS]);
        const marks = shown.map((point) => ({ ...point, x: x(point.x), y: y(point.y), at: point }));
        const down = (event: PointerEvent<HTMLElement>) => {
          if (onBox && event.button === 0) start.current = spotIn(event);
        };
        const move = (event: PointerEvent<HTMLElement>) => {
          if (!start.current || !(event.buttons & 1)) return;
          const to = spotIn(event);
          if (!drag && Math.hypot(to.x - start.current.x, to.y - start.current.y) < 4) return;
          // Only once it is a drag, or the capture would take the click from the dot under the pointer.
          event.currentTarget.setPointerCapture(event.pointerId);
          setDrag({ from: start.current, to });
        };
        const up = (event: PointerEvent<HTMLElement>) => {
          if (!start.current) return;
          if (drag) onBox?.(inBox(marks, drag.from, spotIn(event)));
          else if (!(event.target as Element).closest("[data-mark]")) onBox?.(null);
          start.current = null;
          setDrag(null);
        };
        // Space and Enter choose the focused dot, as a box drawn round it would; Enter opens it instead where dots open.
        const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
          if (!onBox) return;
          if (event.key === "Escape") return onBox(null);
          if (event.key !== " " && (event.key !== "Enter" || onPick)) return;
          const mark = marks[[...event.currentTarget.querySelectorAll("[data-mark]")].indexOf(event.target as Element)];
          if (!mark) return;
          event.preventDefault();
          onBox(toggled(chosen, mark.id));
        };
        return (
          <div
            onKeyDown={onKeyDown}
            className={cn("relative select-none text-micro text-muted", onBox && "touch-pan-y cursor-crosshair")}
            style={{ height }}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={() => {
              start.current = null;
              setDrag(null);
            }}
          >
            {ys.ticks.map((tick, index) => (
              <div key={tick} aria-hidden className={cn("absolute inset-x-0", each && "move")} style={{ top: y(tick) }}>
                <span className="absolute -translate-y-1/2 text-right" style={{ width: left - 12 }}>
                  {yTexts[index]}
                </span>
                <span className={cn("absolute border-t", tick === 0 && "border-strong")} style={{ left, right: RIGHT }} />
              </div>
            ))}
            {fitLabels(xs.ticks.map(x), xTexts.map((text) => text.length * CHAR), left, width).map(({ index, at }) => (
              <span key={xs.ticks[index]} aria-hidden className={cn("absolute -translate-x-1/2 whitespace-nowrap", each && "move")} style={{ left: at, top: height - BOTTOM + 4 }}>
                {xTexts[index]}
              </span>
            ))}
            <span aria-hidden className="absolute left-0 top-0 text-secondary">
              {yLabel}
            </span>
            <span aria-hidden className="absolute bottom-0 right-0 text-secondary">
              {xLabel}
            </span>
            {xLine === undefined ? null : <span aria-hidden className={cn("absolute border-l border-dashed border-muted", each && "move")} style={{ left: x(xLine), top: TOP, bottom: BOTTOM }} />}
            {yLine === undefined ? null : <span aria-hidden className={cn("absolute border-t border-dashed border-muted", each && "move")} style={{ top: y(yLine), left, right: RIGHT }} />}
            {named?.map((word, index) => (
              <span
                key={word}
                aria-hidden
                className="pointer-events-none absolute truncate text-secondary"
                style={{ maxWidth: (width - left - RIGHT) / 2 - 4, ...(index === 0 || index === 3 ? { left } : { right: RIGHT }), top: index < 2 ? TOP - CORNER_ROW : height - BOTTOM + 20 }}
              >
                {word}
              </span>
            ))}
            <div className={cn("absolute inset-0", !each && "draw-x")}>
              {marks.map((mark, index) => {
                const r = Math.max(4, radius(mark.at.size));
                return (
                  <Mark
                    key={mark.id}
                    index={index}
                    count={marks.length}
                    content={{
                      label: mark.label,
                      rows: [
                        { label: xLabel, value: formatAs(xFormat, mark.at.x) },
                        { label: yLabel, value: formatAs(yFormat, mark.at.y), color: mark.color },
                        { label: sizeLabel, value: formatAs(sizeFormat, mark.at.size) },
                        ...(chosen?.has(mark.id) ? [{ value: "Chosen", isNote: true }] : []),
                      ],
                    }}
                    tips={tips}
                    onPick={onPick && (() => onPick(mark.id))}
                    // `chosen` has its own dimming, which pointing must not undo.
                    isInk={!chosen}
                    className={cn("hit-dot absolute -translate-x-1/2 -translate-y-1/2 rounded-full", each && "draw-pop move", chosen && !chosen.has(mark.id) && "opacity-30")}
                    style={{ left: mark.x, top: mark.y, width: 2 * r, height: 2 * r, background: `color-mix(in oklab, ${cssVar(mark.color)} 70%, transparent)`, border: `2px solid ${edgeOf(mark.color)}`, boxShadow: "0 0 0 2px var(--bg-panel)", ...(each && drawWave(mark.x / width)) }}
                  />
                );
              })}
            </div>
            {drag ? (
              <span
                aria-hidden
                className="pointer-events-none absolute border border-accent-text bg-accent-soft"
                style={{ left: Math.min(drag.from.x, drag.to.x), top: Math.min(drag.from.y, drag.to.y), width: Math.abs(drag.to.x - drag.from.x), height: Math.abs(drag.to.y - drag.from.y) }}
              />
            ) : null}
          </div>
        );
      }}
    </Plot>
  );
}
