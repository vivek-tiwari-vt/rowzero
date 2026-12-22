"use client";

import { useId, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { formatAs } from "@/lib/format";
import { cssVar } from "@/lib/palette";
import { bandPath, linePath } from "@/lib/paths";
import { fitLabels, nearestIndex } from "@/lib/scale";
import { BOTTOM, CHAR, TOP, trendLayout, type TrendData } from "@/lib/trendLayout";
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
  const gradient = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [picked, setPicked] = useState<{ index: number; y: number } | null>(null);
  const [said, setSaid] = useState("");
  if (!width || !labels.length) return null;
  const { ticks, left, right, x, y, lines, floors, band, last, nameAt, named, referenceAt } = trendLayout(props, width, height);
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

  return (
    <>
      <svg width={width} height={height} aria-hidden className="block overflow-visible text-micro">
        {ticks.map((tick) => (
          <g key={tick.value}>
            <line x1={left} x2={right} y1={y(tick.value)} y2={y(tick.value)} stroke="var(--border-strong)" strokeDasharray="1 4" strokeLinecap="round" />
            <text x={left - 8} y={y(tick.value) + 4} textAnchor="end" fill="var(--text-muted)">
              {tick.text}
            </text>
          </g>
        ))}
        {fitLabels(labels.map((_, index) => x(index)), labels.map((label) => label.length * CHAR), left, right).map(({ index, at }) => (
          <text key={index} x={at} y={height - 6} textAnchor="middle" fill="var(--text-muted)">
            {labels[index]}
          </text>
        ))}
        <g className="draw-x">
          {band ? <path {...shape(bandPath(band.high, band.low))} fill={cssVar(series[0]?.color ?? "series-1")} fillOpacity={0.14} /> : null}
          {series.map((entry, which) => (
            <g key={entry.id}>
              {kind === "area" ? (
                <linearGradient id={`${gradient}${which}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor={cssVar(entry.color)} stopOpacity={0.28} />
                  <stop offset="1" stopColor={cssVar(entry.color)} stopOpacity={0.02} />
                </linearGradient>
              ) : null}
              {kind === "stack" ? <path {...shape(bandPath(lines[which], floors[which]))} fill={cssVar(entry.color)} stroke="var(--bg-panel)" strokeWidth={2} /> : null}
              {kind === "area" ? <path {...shape(bandPath(lines[which], floors[which]))} fill={`url(#${gradient}${which})`} /> : null}
              {kind === "stack" ? null : (
                <path {...shape(linePath(lines[which]))} fill="none" stroke={cssVar(entry.color)} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" strokeDasharray={entry.dashed ? "5 5" : undefined} />
              )}
              {/* A lone measured point has no line to show it. */}
              {lines[which].map((point, index) =>
                point && !lines[which][index - 1] && !lines[which][index + 1] && index !== last[which] ? <circle key={index} cx={point.x} cy={point.y} r={3} fill={cssVar(entry.color)} /> : null,
              )}
            </g>
          ))}
          {/* After every fill, or the layer above cuts the dot in half. Named stacks have their dots beside the names. */}
          {kind === "stack" && named
            ? null
            : series.map((entry, which) => {
                const end = lines[which][last[which]];
                return end ? <circle key={entry.id} className="move" cx={end.x} cy={end.y} r={4} fill={cssVar(entry.color)} stroke="var(--bg-panel)" strokeWidth={2} /> : null;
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
        {named
          ? series.map((entry, which) =>
              nameAt[which] === null ? null : (
                <g key={entry.id}>
                  <circle cx={right + 10} cy={nameAt[which]} r={3} fill={cssVar(entry.color)} />
                  <text x={right + 16} y={(nameAt[which] as number) + 4} fill="var(--text-secondary)">
                    {entry.label}
                  </text>
                </g>
              ),
            )
          : null}
        {active === null ? null : (
          <g>
            <line x1={x(active)} x2={x(active)} y1={TOP} y2={height - BOTTOM} stroke="var(--border-strong)" />
            {lines.map((points, which) => {
              const point = points[active];
              return point ? <circle key={series[which].id} cx={point.x} cy={point.y} r={4} fill={cssVar(series[which].color)} stroke="var(--bg-panel)" strokeWidth={2} /> : null;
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
      {active === null || !picked ? null : <Tooltip tip={{ label: labels[active], rows: rowsAt(active), x: x(active), y: picked.y }} />}
      <span className="sr-only" aria-live="polite">
        {said}
      </span>
    </>
  );
}
