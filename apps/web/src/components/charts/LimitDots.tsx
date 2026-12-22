"use client";

import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import { CHAR, CHART_HEIGHT, type Format, type LimitDot } from "@/lib/charts";
import { cn } from "@/lib/cn";
import { formatAs, formatTicks } from "@/lib/format";
import { isSideways, limitForKey, limitSaid, snapLimit, splitAtLimit, startsAlone } from "@/lib/layout/limit";
import { clampCenter, fitLabels, linear, niceScale } from "@/lib/scale";
import { Mark } from "./Mark";
import { Plot } from "./Plot";

const TOP = 52;
const BOTTOM = 40;
const RIGHT = 24;

interface Props {
  dots: readonly LimitDot[];
  limit: number;
  onLimit: (limit: number) => void;
  /** The highest limit the line can be dragged to. */
  max: number;
  format?: Format;
  height?: number;
  onPick?: (id: string) => void;
}

/** Each fix by what it costs and what it is worth, split by a line you drag: what starts by itself, what asks you. */
export function LimitDots({ dots, limit, onLimit, max, format = "usd", height = CHART_HEIGHT.mid, onPick }: Props) {
  const press = useRef<{ x: number; y: number; limit: number; grip: boolean; dragging: boolean } | null>(null);
  const at = snapLimit(limit, max);
  const { alone, asks } = splitAtLimit(dots, at);
  const money = (value: number) => formatAs(format, value);
  const worth = niceScale(dots.map((dot) => dot.worth), { zero: true });
  const worthTexts = formatTicks(format, worth.ticks);
  const costs = niceScale([0, max], { zero: true });
  const costTicks = costs.ticks.filter((tick) => tick <= max);
  const costTexts = formatTicks(format, costTicks);
  const left = 20 + CHAR.micro * Math.max(...worthTexts.map((text) => text.length));
  const tag = `Up to ${money(at)}`;
  const said = limitSaid({ count: alone.count, worth: money(alone.worth) }, { count: asks.count, worth: money(asks.worth) });
  const sides = [
    { title: "Start by themselves", ...alone, swatch: "bg-series-1" },
    { title: "Ask you first", ...asks, swatch: "border border-muted" },
  ];

  return (
    <div className="num flex flex-col gap-3">
      <dl className="grid grid-cols-2 gap-4">
        {sides.map((side) => (
          <div key={side.title} className="flex flex-col">
            <dt className="flex items-center gap-2 text-dense text-secondary">
              <span aria-hidden className={cn("size-2 shrink-0 rounded-full", side.swatch)} />
              {side.title}
            </dt>
            <dd className="text-figure font-medium">{side.count}</dd>
            <dd className="text-dense text-muted">worth {money(side.worth)}</dd>
          </div>
        ))}
      </dl>
      <Plot height={height}>
        {(width, tips) => {
          if (!width) return null;
          const x = linear([0, Math.max(1, max)], [left, width - RIGHT]);
          const y = linear(worth.domain, [height - BOTTOM, TOP]);
          const span = Math.max(1, width - RIGHT - left);
          const take = (event: PointerEvent<HTMLElement>) => {
            event.currentTarget.querySelector<HTMLElement>("[role=slider]")?.focus({ preventScroll: true });
            event.currentTarget.setPointerCapture(event.pointerId);
          };
          const down = (event: PointerEvent<HTMLElement>) => {
            const target = event.target as Element;
            if (event.button !== 0) return;
            const grip = target.closest("[data-grip]") !== null;
            press.current = { x: event.clientX, y: event.clientY, limit: at, grip, dragging: grip };
            if (!grip) return;
            event.preventDefault();
            take(event);
          };
          const move = (event: PointerEvent<HTMLElement>) => {
            const held = press.current;
            if (!held || !(event.buttons & 1)) return;
            const dx = event.clientX - held.x;
            if (!held.dragging) {
              if (!isSideways(dx, event.clientY - held.y)) return;
              held.dragging = true;
              take(event);
            }
            // The grip moves by how far it is pulled; a drag elsewhere brings the line to the pointer.
            const next = held.grip ? held.limit + (dx / span) * max : ((event.clientX - event.currentTarget.getBoundingClientRect().left - left) / span) * max;
            if (snapLimit(next, max) !== at) onLimit(snapLimit(next, max));
          };
          const cancel = () => {
            if (press.current && press.current.limit !== at) onLimit(press.current.limit);
            press.current = null;
          };
          const onKeyDown = (event: KeyboardEvent) => {
            const next = limitForKey(event, at, max);
            if (next === null) return;
            event.preventDefault();
            if (next !== at) onLimit(next);
          };
          return (
            <div
              className="relative cursor-ew-resize touch-pan-y select-none text-micro text-muted"
              style={{ height }}
              onPointerDown={down}
              onPointerMove={move}
              onPointerUp={() => (press.current = null)}
              onPointerCancel={cancel}
            >
              <span aria-hidden className="absolute rounded-sm bg-accent-soft" style={{ left, width: x(at) - left, top: TOP, bottom: BOTTOM }} />
              {worth.ticks.map((tick, index) => (
                <div key={tick} aria-hidden className="absolute inset-x-0" style={{ top: y(tick) }}>
                  <span className="absolute -translate-y-1/2 whitespace-nowrap text-right" style={{ width: left - 12 }}>
                    {worthTexts[index]}
                  </span>
                  <span className={cn("absolute border-t", tick === 0 && "border-strong")} style={{ left, right: RIGHT }} />
                </div>
              ))}
              {fitLabels(costTicks.map(x), costTexts.map((text) => text.length * CHAR.micro), left, width).map(({ index, at: center }) => (
                <span key={index} aria-hidden className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: center, top: height - BOTTOM + 4 }}>
                  {costTexts[index]}
                </span>
              ))}
              <span aria-hidden className="absolute left-0" style={{ top: 24 }}>
                Worth
              </span>
              <span aria-hidden className="absolute bottom-0 right-0">
                Cost of the fix
              </span>
              {dots.map((dot, index) => {
                const starts = startsAlone(dot.cost, at);
                return (
                  <Mark
                    key={dot.id}
                    index={index}
                    count={dots.length}
                    content={{ label: dot.label, rows: [{ label: "Cost", value: money(dot.cost) }, { label: "Worth", value: money(dot.worth) }, { value: starts ? "Starts by itself" : "Asks you first", isNote: true }] }}
                    tips={tips}
                    onPick={onPick && (() => onPick(dot.id))}
                    className={cn("hit-dot absolute -translate-x-1/2 -translate-y-1/2 rounded-full", starts ? "bg-series-1" : "border border-muted bg-panel")}
                    style={{ left: x(Math.min(max, Math.max(0, dot.cost))), top: y(dot.worth), width: 12, height: 12 }}
                  />
                );
              })}
              <div
                role="slider"
                tabIndex={0}
                aria-label="Limit for starting by itself"
                aria-orientation="horizontal"
                aria-valuemin={0}
                aria-valuemax={max}
                aria-valuenow={at}
                aria-valuetext={tag}
                onKeyDown={onKeyDown}
                className="group pointer-events-none absolute flex -translate-x-1/2 justify-center focus-visible:outline-none"
                style={{ left: x(at), top: 0, bottom: BOTTOM, width: 44 }}
              >
                <span aria-hidden className="absolute bottom-0 border-l border-accent-text" style={{ top: TOP - 8, left: 21, borderLeftWidth: 2 }} />
                <span aria-hidden className="absolute top-0 whitespace-nowrap rounded-md bg-accent px-2 py-0.5 text-dense font-medium text-accent-contrast group-focus-visible:outline group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-accent-text" style={{ left: 22 + clampCenter(x(at), tag.length * CHAR.dense + 16, 0, width) - x(at), transform: "translateX(-50%)" }}>
                  {tag}
                </span>
                <span aria-hidden data-grip className="pointer-events-auto absolute touch-none" style={{ width: 44, height: 44, top: "calc(50% - 22px)", left: 0 }}>
                  <span className="absolute rounded-full border border-accent-text bg-panel group-hover:bg-accent-soft" style={{ width: 16, height: 32, top: 6, left: 14 }}>
                    <span className="absolute inset-y-2 border-l border-accent-text" style={{ left: 4 }} />
                    <span className="absolute inset-y-2 border-l border-accent-text" style={{ left: 8 }} />
                  </span>
                </span>
              </div>
            </div>
          );
        }}
      </Plot>
      <p className="sr-only" aria-live="polite">
        {said}
      </p>
    </div>
  );
}
