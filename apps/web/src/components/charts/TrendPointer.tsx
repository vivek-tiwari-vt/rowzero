"use client";

import { motion, useTransform, type MotionValue } from "motion/react";
import { useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { useSpringTo } from "@/hooks/useSpringTo";
import { useTip, type TipContent } from "@/hooks/useTip";
import { edgeOf, type ColorKey } from "@/lib/charts";
import { cn } from "@/lib/cn";
import { endsOf, stretchForKey } from "@/lib/stretch";
import type { useStretch } from "@/hooks/useStretch";
import type { Point } from "@/lib/paths";
import { keyStep } from "@/lib/pointer";
import { clampCenter, nearestIndex } from "@/lib/scale";
import { BOTTOM, CHAR, TOP } from "@/lib/trendLayout";
import { Tooltip } from "./Tooltip";

/** Above this many points one step is too small to glide. */
const FAR = 60;

export interface DrawnLine {
  id: string;
  color: ColorKey;
  /** Null where nothing was measured, and where a stacked layer is worth nothing. */
  points: readonly (Point | null)[];
  /** The height of the drawn line at any x. */
  curve: (x: number) => number | null;
}

function Dot({ px, line, end }: { px: MotionValue<number>; line: DrawnLine; end: Point }) {
  // Crossing a gap, or a hair past the last point, there is no curve: wait at the height it is going to.
  const y = useTransform(px, (x) => line.curve(x) ?? end.y);
  return <motion.span className="trend-dot" style={{ x: px, y, color: edgeOf(line.color) }} />;
}

interface Props {
  labels: readonly string[];
  lines: readonly DrawnLine[];
  /** The axis labels that fit. */
  printed: readonly { index: number; at: number; text: string }[];
  xAt: (index: number) => number;
  left: number;
  right: number;
  width: number;
  height: number;
  rowsAt: (index: number) => TipContent["rows"];
  onPick?: (id: string) => void;
  /** Set on a chart that can be read in parts. */
  stretch?: ReturnType<typeof useStretch>;
  /** Says what a stretch comes to; null says the whole chart. */
  tell: (ends: readonly [number, number] | null) => void;
  /** The names at the line ends: above the overlay, so they can be pointed at. */
  children?: ReactNode;
}

/**
 * Everything on a time chart that answers the pointer and the arrow keys: the line at the nearest point, its dots, the
 * date on the axis and the tooltip. It holds that state, so moving renders nothing of the drawing.
 */
export function TrendPointer({ labels, lines, printed, xAt, left, right, width, height, rowsAt, onPick, stretch, tell, children }: Props) {
  const tips = useTip();
  const { value, go } = useSpringTo();
  const [said, setSaid] = useState("");
  /** Where the pointer rests, px; null after a key. */
  const pointer = useRef<number | null>(null);
  /** The point last shown: kept through Escape, forgotten when the pointer or focus leaves. */
  const [last, setLast] = useState<number | null>(null);
  const seen = useRef<{ layer: Element | null; width: number; count: number; index: number; x: number }>({ layer: null, width: 0, count: 0, index: 0, x: 0 });

  const count = labels.length;
  const active = tips.at ? Math.min(Number(tips.at.id), count - 1) : null;
  /** What Enter opens and a keyboard's focus reads out. */
  const current = Math.min(last ?? count - 1, count - 1);
  const wanted = active === null ? 0 : labels[active].length * CHAR + 16;
  const pill = Math.min(width, wanted);
  const px = useTransform(value, (x) => Math.min(right, Math.max(left, x)));
  const pillAt = useTransform(px, (x) => clampCenter(x, pill, 0, width));
  const pillRests = active === null || tips.at?.isLeaving ? null : clampCenter(xAt(active), pill, 0, width);

  const show = (index: number, plot: Element) => {
    setLast(index);
    tips.show(String(index), plot, { x: xAt(index), y: 0, gap: 16, isPinned: true });
  };
  // The ref of a plain element, so it runs on every commit: a new point, new data, a new width.
  const settle = (layer: HTMLDivElement | null) => {
    if (!layer || active === null) return;
    const was = seen.current;
    seen.current = { layer, width, count, index: active, x: xAt(active) };
    const isNew = was.layer !== layer;
    // Wider axis numbers move a point without changing the count or the width.
    const hasChanged = !isNew && (was.count !== count || was.width !== width || (was.index === active && was.x !== xAt(active)));
    // New data under a still pointer: the point is the one now under it.
    const index = hasChanged && pointer.current !== null ? nearestIndex(pointer.current, left, right, count) : active;
    go(xAt(index), isNew || was.width !== width || count > FAR);
    if (hasChanged && !tips.at?.isLeaving) show(index, layer);
  };

  const indexAt = (event: MouseEvent<HTMLElement>) => nearestIndex(event.clientX - event.currentTarget.getBoundingClientRect().left, left, right, count);
  const follow = (event: PointerEvent<HTMLElement>) => {
    pointer.current = event.clientX - event.currentTarget.getBoundingClientRect().left;
    show(indexAt(event), event.currentTarget);
  };
  const say = (index: number, plot: Element) => {
    pointer.current = null;
    show(index, plot);
    setSaid(`${labels[index]}: ${rowsAt(index).map((row) => `${row.label} ${row.value}`).join(", ")}`);
  };
  const place = (event: PointerEvent<HTMLElement>) => ({ pointer: event.pointerId, x: event.clientX, y: event.clientY, index: indexAt(event) });
  const release = (event: PointerEvent<HTMLElement>, type: "up" | "cancel") => {
    const kept = stretch?.send({ type, pointer: event.pointerId }).kept;
    if (kept) tell(endsOf(kept));
  };
  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    follow(event);
    if (event.isPrimary && event.button === 0 && !event.ctrlKey) stretch?.send({ type: "down", ...place(event) });
  };
  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const drag = stretch?.send({ type: "move", ...place(event), isHeld: (event.buttons & 1) === 1 });
    if (drag?.began) {
      // Only now: a capture on the press would take the page's scroll and the click from others.
      event.currentTarget.setPointerCapture(event.pointerId);
      event.currentTarget.focus({ preventScroll: true }); // Safari does not focus a button that is pressed.
      tips.hide();
    }
    if (drag?.kept) tell(endsOf(drag.kept)); // The button was let go outside the window.
    if (!drag?.is) follow(event);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape" && stretch?.kept) {
      event.preventDefault(); // Or the full-size view would close as well.
      stretch.keep(null);
      tell(null);
      return;
    }
    const at = last === null ? (stretch?.kept?.head ?? current) : current;
    const grown = stretch ? stretchForKey(event, stretch.kept, at, count) : null;
    if (stretch && grown) {
      event.preventDefault();
      stretch.keep(grown);
      show(grown.head, event.currentTarget);
      tell(endsOf(grown));
      return;
    }
    if (event.key === "Escape") {
      if (!tips.at || tips.at.isLeaving) return;
      // Says "used", so a dialog or panel around the chart stays open.
      event.preventDefault();
      tips.hide();
      return;
    }
    if (event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return;
    const next = keyStep(event.key, last === null ? null : current, count);
    if (next === null) return;
    event.preventDefault();
    say(next, event.currentTarget);
  };
  const leave = () => {
    tips.hide();
    setLast(null);
  };
  const Overlay = onPick ? "button" : "div";

  return (
    <>
      {printed.map(({ index, at, text }) => (
        <span
          key={index}
          aria-hidden
          // The pill takes the place of a label it would touch.
          className={cn("trend-label pointer-events-none absolute -translate-x-1/2 whitespace-nowrap text-micro text-muted", pillRests !== null && Math.abs(at - pillRests) < (text.length * CHAR + pill) / 2 + 8 && "opacity-0")}
          style={{ left: at, top: height - 18 }}
        >
          {text}
        </span>
      ))}
      <Overlay
        type={onPick ? "button" : undefined}
        role={onPick ? undefined : "group"}
        tabIndex={0}
        aria-label={`${onPick ? `Open ${labels[current]}. Arrow keys move between points.` : "Chart points. Arrow keys move between them."}${stretch ? " Shift with the arrow keys reads a part." : ""}`}
        className={cn("absolute inset-x-0 top-0 touch-pan-y rounded-sm", stretch && "select-none")}
        style={{ height }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(event) => release(event, "up")}
        onLostPointerCapture={(event) => release(event, "cancel")}
        // A tap sends "leave" before its click: the tooltip of a touch stays until focus moves on.
        onPointerLeave={(event) => event.pointerType !== "touch" && leave()}
        onPointerCancel={(event) => {
          release(event, "cancel");
          tips.hide();
        }}
        // Focus that came with a pointer must not jump away from the point under it.
        onFocus={(event) => event.currentTarget.matches(":focus-visible") && say(current, event.currentTarget)}
        onBlur={leave}
        onKeyDown={onKeyDown}
        // `detail` is 0 for a click made with the keyboard.
        onClick={
          onPick &&
          ((event: MouseEvent<HTMLElement>) => {
            // `detail` is 0 for Enter, which is never the end of a drag.
            if (event.detail && stretch?.endsDrag()) return;
            onPick(labels[event.detail ? indexAt(event) : current]);
          })
        }
      />
      {children}
      {active === null ? null : (
        <div
          ref={settle}
          aria-hidden
          className={cn("pointer-events-none absolute inset-0", tips.at?.isLeaving && "tip-out")}
          onAnimationEnd={(event) => event.animationName === "tip-out" && tips.gone()}
        >
          <motion.div className="crosshair" style={{ x: px, top: TOP, height: height - BOTTOM - TOP }} />
          {lines.map((line) => {
            const end = line.points[active];
            return end ? <Dot key={line.id} px={px} line={line} end={end} /> : null;
          })}
          {/* Its text stands on the line of the axis labels. */}
          <motion.div className="absolute left-0" style={{ x: pillAt, top: height - 20 }}>
            <span className="absolute flex h-pill -translate-x-1/2 items-center whitespace-nowrap rounded-full bg-primary px-2 text-micro font-medium text-panel" style={{ maxWidth: width }}>
              <span className="truncate">{labels[active]}</span>
            </span>
          </motion.div>
          <Tooltip tips={tips} label={labels[active]} rows={rowsAt(active)} isTrend isLabelCut={wanted > width} />
        </div>
      )}
      <span className="sr-only" aria-live="polite">
        {said}
      </span>
    </>
  );
}
