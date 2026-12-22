"use client";

import { useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { useGlide } from "@/hooks/useGlide";
import { useTip } from "@/hooks/useTip";
import { edgeOf, tintOf, type Format } from "@/lib/charts";
import { cn } from "@/lib/cn";
import { formatAs } from "@/lib/format";
import { after, countAt, framed, liveLayout, livePoints, place, SHOWN, TOP, totalAt, type Frame, type LiveLayout, type LivePoint } from "@/lib/liveLine";
import { linePath } from "@/lib/paths";
import { keyStep } from "@/lib/pointer";
import { BOTTOM } from "@/lib/trendLayout";
import type { LiveLineProps } from "./LiveLine";
import { Tooltip } from "./Tooltip";

/** From the dot up to the top of the figure over it. */
const FIGURE = 34;

const move = (mark: Element, x: number, y: number) => mark.setAttribute("transform", `translate(${x.toFixed(2)} ${y.toFixed(2)})`);

/** Puts everything that moves where `frame` says. Runs outside React, on every frame of a glide. */
function draw(root: HTMLElement, points: readonly LivePoint[], layout: LiveLayout, format: Format, height: number, moving: Frame) {
  const frame = framed(points, moving);
  const at = place(layout, frame, height);
  const total = totalAt(points, frame.edge);
  const tip = at.y(total);
  const all = <T extends Element>(name: string) => root.querySelectorAll<T>(`[data-${name}]`);
  all("line").forEach((line) => line.setAttribute("d", linePath(livePoints(points, frame, at))));
  all("tip").forEach((dot) => move(dot, layout.right, tip));
  all<HTMLElement>("figure").forEach((figure) => {
    figure.style.transform = `translateY(${Math.max(0, tip - FIGURE).toFixed(2)}px)`;
    // On its way it rolls in whole units; cents only once it has arrived.
    figure.textContent = formatAs(format, Number.isInteger(frame.edge) ? total : Math.round(total));
  });
  all<SVGElement>("tick").forEach((tick) => {
    const y = at.y(Number(tick.dataset.tick));
    move(tick, 0, y);
    tick.style.opacity = y < TOP - 1 || y > height - BOTTOM + 1 ? "0" : "1";
  });
  all<SVGElement>("time").forEach((time) => {
    const count = Number(time.dataset.time);
    move(time, at.x(count), 0);
    time.style.opacity = at.isWhole(count) ? "1" : "0";
  });
  all<SVGElement>("picked").forEach((mark) => {
    // While the line catches up the point read may not be on screen yet: the marker rides at its end.
    const count = Math.min(frame.edge, Math.max(frame.edge - SHOWN, Number(mark.dataset.picked)));
    move(mark, at.x(count), 0);
    mark.querySelector("circle")?.setAttribute("cy", at.y(totalAt(points, count)).toFixed(2));
  });
}

/** React draws what there is; `useGlide` moves it. Pointing at it, or standing on it with the keyboard, holds it still. */
export function LiveSurface({ points, format, names, color = "series-1", onPick, width, height }: LiveLineProps & { width: number; height: number }) {
  const root = useRef<HTMLDivElement>(null);
  /** The point that is read, and how many points there were when the reading began. */
  const [held, setHeld] = useState<{ end: number; count: number } | null>(null);
  const [said, setSaid] = useState("");
  /** The point last read: kept through Escape, forgotten when the pointer or focus leaves. */
  const [last, setLast] = useState<number | null>(null);
  const tips = useTip();
  /** The point the tooltip tells of, also while it fades. */
  const told = tips.at ? Math.min(Number(tips.at.id), points.length) : null;
  const end = Math.min(held?.end ?? points.length, points.length);
  const count = held && held.count <= end ? held.count : null;
  const first = Math.max(1, end - SHOWN + 1);
  /** `last` while it is still on screen: where the arrows go on from and what Enter opens. */
  const read = last === null ? null : Math.min(end, Math.max(first, last));
  /** How many there were at first view: none of those has just arrived. */
  const [opened] = useState(end);
  const layout = liveLayout(points, end, format, width);
  const shown = useGlide(layout.target, (frame) => {
    if (root.current) draw(root.current, points, layout, format, height, frame);
  });

  const rowsAt = (at: number) => [
    { label: names.total, value: formatAs(format, after(points, at)), color },
    { label: names.step, value: formatAs(format, after(points, at) - after(points, at - 1)) },
  ];
  const nameOf = (at: number) => `${points[at - 1].label}, ${points[at - 1].at} UTC`;
  const hold = (at: number, plot: Element) => {
    // The same object on the same point, so a move along one point renders nothing.
    setHeld((now) => (now?.count === at ? now : { end: now?.end ?? points.length, count: at }));
    setLast(at);
    tips.show(String(at), plot, { x: place(layout, layout.target, height).x(at), y: 0, gap: 16, isPinned: true });
  };
  const release = () => {
    setHeld(null);
    tips.hide();
  };
  const leave = () => {
    release();
    setLast(null);
  };
  const under = (event: MouseEvent<HTMLElement>) => countAt(event.clientX - event.currentTarget.getBoundingClientRect().left, layout, shown.current?.edge ?? end, end);
  const point = (event: PointerEvent<HTMLElement>) => hold(under(event), event.currentTarget);
  const say = (at: number, plot: Element) => {
    hold(at, plot);
    setSaid(`${nameOf(at)}: ${rowsAt(at).map((row) => `${row.label} ${row.value}`).join(", ")}`);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    // With Cmd, Ctrl or Alt an arrow is the browser's.
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === "Escape" && held) {
      event.preventDefault();
      return release();
    }
    const next = keyStep(event.key, read === null ? null : read - first, end - first + 1);
    if (next === null) return;
    event.preventDefault();
    say(first + next, event.currentTarget);
  };
  const Overlay = onPick ? "button" : "div";

  return (
    <div ref={root} className="h-full">
      <svg width={width} height={height} aria-hidden className="absolute inset-0 text-micro">
        {layout.ticks.map((tick) => (
          <g key={tick.value} data-tick={tick.value}>
            <line x1={layout.left} x2={layout.right} stroke={tick.value === 0 ? "var(--border-strong)" : "var(--border-subtle)"} />
            <text x={layout.left - 8} y={4} textAnchor="end" fill="var(--text-muted)">
              {tick.text}
            </text>
          </g>
        ))}
      </svg>
      <div className="draw-x absolute inset-0">
        {/* The window the line slides through: it ends under the dot, and fades out at the left. */}
        <div className="live-window absolute inset-y-0 overflow-hidden" style={{ left: layout.left, width: layout.right - layout.left }}>
          <svg width={width} height={height} aria-hidden className="absolute top-0 text-micro" style={{ left: -layout.left }}>
            <path data-line fill="none" stroke={edgeOf(color)} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            {layout.times.map((time) => (
              <text key={time.count} data-time={time.count} y={height - 6} textAnchor="middle" fill="var(--text-muted)" className="move">
                {time.at}
              </text>
            ))}
          </svg>
        </div>
        <svg width={width} height={height} aria-hidden className="absolute inset-0 overflow-visible text-micro">
          {/* Outside the window, which would fade it at the left and cut it in half at the newest point. */}
          {count === null ? null : (
            <g data-picked={count}>
              <line y1={TOP} y2={height - BOTTOM} stroke="var(--text-muted)" />
              <circle r={4} fill={edgeOf(color)} stroke="var(--bg-panel)" strokeWidth={2} />
            </g>
          )}
          <g fill="var(--text-muted)">
            {layout.first ? (
              <text x={layout.first.x} y={height - 6}>
                {layout.first.at}
              </text>
            ) : null}
            <text x={layout.right} y={height - 6} textAnchor="end">
              {layout.last}
            </text>
          </g>
          <g data-tip>
            {/* A new circle for every point that arrives, so each one is answered with one pulse. */}
            {end === opened ? null : <circle key={end} r={4} fill={edgeOf(color)} className="live-pulse" />}
            <circle r={4} fill={edgeOf(color)} stroke="var(--bg-panel)" strokeWidth={2} />
          </g>
        </svg>
        {/* Empty for React: `draw` writes its words. Hidden while a point is read: the tooltip stands there with the total. */}
        <p data-figure aria-hidden className={cn("absolute right-0 top-0 whitespace-nowrap rounded-md px-2 py-0.5 text-dense font-medium text-primary", count !== null && "invisible")} style={{ background: tintOf(color, 22) }} />
      </div>
      <Overlay
        type={onPick ? "button" : undefined}
        role={onPick ? undefined : "group"}
        tabIndex={0}
        aria-label={`${onPick ? `Open ${points[(read ?? end) - 1].label}. ` : ""}The newest ${end - first + 1}, held still while you are here. Arrow keys move between them.`}
        className="absolute inset-0 rounded-sm"
        style={{ touchAction: "pan-y" }}
        onPointerDown={point}
        onPointerMove={point}
        // Also when a finger lifts: a phone gives no blur, and the line would stand still for good.
        onPointerLeave={leave}
        onPointerCancel={leave}
        onFocus={(event) => event.currentTarget.matches(":focus-visible") && say(read ?? end, event.currentTarget)}
        onBlur={leave}
        onKeyDown={onKeyDown}
        // `detail` is 0 for a click made with the keyboard.
        onClick={onPick && ((event: MouseEvent<HTMLElement>) => onPick(points[(event.detail ? under(event) : (read ?? end)) - 1].id))}
      />
      {told === null ? null : <Tooltip tips={tips} label={nameOf(told)} rows={rowsAt(told)} isLeaving={tips.at?.isLeaving} isTrend isLabelCut />}
      <span className="sr-only" aria-live="polite">
        {said}
      </span>
    </div>
  );
}
