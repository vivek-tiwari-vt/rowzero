"use client";

import { useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { edgeOf } from "@/lib/charts";
import { formatAs } from "@/lib/format";
import { cssVar } from "@/lib/palette";
import { bandPath, hasThickness, layerEdge, linePath } from "@/lib/paths";
import { nearestIndex } from "@/lib/scale";
import { BOTTOM, TOP, trendLayout, type TrendData } from "@/lib/trendLayout";
import { Tooltip } from "./Tooltip";

/** A path that also glides from its old shape to its new one where the browser can transition `d`. */
const shape = (d: string) => ({ d, className: "move", style: { d: `path("${d}")` } as CSSProperties });

interface SurfaceProps extends TrendData {
  onPick?: (id: string) => void;
  width: number;
  height: number;
}

/** The drawing itself, with a crosshair that snaps to the nearest point under the pointer or the arrow keys. */
export function TrendSurface(props: SurfaceProps) {
  const { kind, labels, series, reference, range, format, onPick, width, height } = props;
  const [picked, setPicked] = useState<{ index: number; y: number } | null>(null);
  const [said, setSaid] = useState("");
  if (!width || !labels.length) return null;
  const { ticks, axis, left, right, x, y, lines, floors, band, last, nameAt, nameY, named, referenceAt } = trendLayout(props, width, height);
  const active = picked && picked.index < labels.length ? picked.index : null;

  const rowsAt = (index: number) => [
    ...series.map((entry) => ({ label: entry.label, value: formatAs(format, entry.values[index] ?? null), color: entry.color })),
    ...(range ? [{ label: range.label, value: `${formatAs(format, range.low[index] ?? null)} to ${formatAs(format, range.high[index] ?? null)}` }] : []),
    ...(reference ? [{ label: reference.label, value: formatAs(format, reference.value) }] : []),
  ];
  const say = (index: number) => {
    setPicked({ index, y: TOP });
    setSaid(`${labels[index]}: ${rowsAt(index).map((row) => `${row.label} ${row.value}`).join(", ")}`);
  };
  const indexAt = (event: MouseEvent<HTMLElement>) => nearestIndex(event.clientX - event.currentTarget.getBoundingClientRect().left, left, right, labels.length);
  const nearest = (event: PointerEvent<HTMLElement>) => setPicked({ index: indexAt(event), y: event.clientY - event.currentTarget.getBoundingClientRect().top });
  const hide = () => setPicked(null);
  const onKeyDown = (event: KeyboardEvent) => {
    const next = { ArrowLeft: (active ?? labels.length) - 1, ArrowRight: (active ?? -1) + 1, Home: 0, End: labels.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    say(Math.min(labels.length - 1, Math.max(0, next)));
  };
  const Overlay = onPick ? "button" : "div";
  /** False where a stacked layer is worth nothing: a dot there would sit on the layer below in the wrong colour. */
  const shows = (which: number, index: number) => kind !== "stack" || hasThickness(lines[which][index], floors[which][index]);

  const names = named
    ? series.flatMap((entry, which) => {
        const [mark, at] = [nameAt[which], nameY[which]];
        return mark === null || at === null ? [] : [{ entry, mark, at }];
      })
    : [];

  return (
    <>
      <svg width={width} height={height} aria-hidden className="block overflow-visible text-micro">
        {ticks.map((tick) => (
          <g key={tick.value}>
            <line x1={left} x2={right} y1={y(tick.value)} y2={y(tick.value)} stroke={tick.value === 0 ? "var(--border-strong)" : "var(--border-subtle)"} />
            <text x={left - 8} y={y(tick.value) + 4} textAnchor="end" fill="var(--text-muted)">
              {tick.text}
            </text>
          </g>
        ))}
        {axis.map(({ index, at, text }) => (
          <text key={index} x={at} y={height - 6} textAnchor="middle" fill="var(--text-muted)">
            {text}
          </text>
        ))}
        <g className="draw-x">
          {band ? <path {...shape(bandPath(band.high, band.low))} fill={cssVar(series[0]?.color ?? "series-1")} fillOpacity={0.16} /> : null}
          {series.map((entry, which) => {
            const points = lines[which];
            const few = points.filter(Boolean).length <= 12;
            const line = kind === "stack" ? layerEdge(points, floors[which]) : linePath(points);
            const solid = edgeOf(entry.color);
            return (
              <g key={entry.id} data-color={entry.color}>
                {kind === "line" ? null : <path {...shape(bandPath(points, floors[which]))} fill={cssVar(entry.color)} fillOpacity={0.2} />}
                <path {...shape(line)} fill="none" stroke={solid} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" strokeDasharray={entry.dashed ? "5 5" : undefined} />
                {/* Every point of a short series; of a long one, only those with no line to show them. */}
                {points.map((point, index) =>
                  point && index !== last[which] && shows(which, index) && (few || (!points[index - 1] && !points[index + 1])) ? <circle key={index} cx={point.x} cy={point.y} r={3} fill={solid} /> : null,
                )}
              </g>
            );
          })}
          {/* After every fill, or the layer above cuts the dot in half. A stack's end dot sits in the middle of its layer. */}
          {series.map((entry, which) => {
            const end = lines[which][last[which]];
            const at = kind === "stack" ? nameAt[which] : end?.y;
            return end && typeof at === "number" && shows(which, last[which]) ? <circle key={entry.id} data-color={entry.color} className="move" cx={end.x} cy={at} r={4} fill={edgeOf(entry.color)} stroke="var(--bg-panel)" strokeWidth={2} /> : null;
          })}
        </g>
        {reference && referenceAt ? (
          <g>
            <line x1={left} x2={right} y1={y(reference.value)} y2={y(reference.value)} stroke="var(--text-muted)" strokeDasharray="4 4" />
            <text x={referenceAt.x} y={referenceAt.y} fill="var(--text-secondary)" stroke="var(--bg-panel)" strokeWidth={4} paintOrder="stroke">
              {reference.label}
            </text>
          </g>
        ) : null}
        {/* A name that had to move to make room is joined to its mark. */}
        {names.map(({ entry, mark, at }) =>
          Math.abs(at - mark) > 1 ? <line key={entry.id} data-color={entry.color} x1={right + 4} y1={mark} x2={right + 10} y2={at} stroke="var(--border-strong)" /> : null,
        )}
        {active === null ? null : (
          <g>
            <line x1={x(active)} x2={x(active)} y1={TOP} y2={height - BOTTOM} stroke="var(--border-strong)" />
            {lines.map((points, which) => {
              const point = points[active];
              return point && shows(which, active) ? <circle key={series[which].id} cx={point.x} cy={point.y} r={4} fill={edgeOf(series[which].color)} stroke="var(--bg-panel)" strokeWidth={2} /> : null;
            })}
          </g>
        )}
      </svg>
      <Overlay
        type={onPick ? "button" : undefined}
        role={onPick ? undefined : "group"}
        tabIndex={0}
        aria-label={onPick ? `Open ${labels[active ?? labels.length - 1]}. Arrow keys move between points.` : "Chart points. Arrow keys move between them."}
        className="absolute inset-x-0 top-0 rounded-sm"
        style={{ height }}
        onPointerDown={nearest}
        onPointerMove={nearest}
        // A tap sends "leave" before its click: the tooltip of a touch stays until focus moves on.
        onPointerLeave={(event) => event.pointerType !== "touch" && hide()}
        onPointerCancel={hide}
        // Focus that came with a pointer must not jump away from the point under it.
        onFocus={(event) => event.currentTarget.matches(":focus-visible") && say(active ?? labels.length - 1)}
        onBlur={hide}
        onKeyDown={onKeyDown}
        // `detail` is 0 for a click made with the keyboard.
        onClick={onPick && ((event: MouseEvent<HTMLElement>) => onPick(labels[event.detail ? indexAt(event) : (active ?? labels.length - 1)]))}
      />
      {/* HTML and after the overlay, so a name can be pointed at and focused to raise its series. */}
      {names.map(({ entry, at }) => (
        <span key={entry.id} data-legend={entry.color} data-color={entry.color} tabIndex={0} className="absolute flex min-h-6 -translate-y-1/2 items-center whitespace-nowrap rounded-sm text-micro text-secondary" style={{ left: right + 12, top: at }}>
          {entry.label}
        </span>
      ))}
      {active === null || !picked ? null : <Tooltip tip={{ label: labels[active], rows: rowsAt(active), x: x(active), y: picked.y }} />}
      <span className="sr-only" aria-live="polite">
        {said}
      </span>
    </>
  );
}
