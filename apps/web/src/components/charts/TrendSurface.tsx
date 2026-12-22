"use client";

import { useId, useState } from "react";
import { useStretch } from "@/hooks/useStretch";
import type { Tips } from "@/hooks/useTip";
import { edgeOf, fillStops } from "@/lib/charts";
import { formatAs } from "@/lib/format";
import { cssVar } from "@/lib/palette";
import type { PlacedMoment } from "@/lib/layout/moments";
import { stretchSaid, stripTexts, type Reading } from "@/lib/stretch";
import { hasThickness, layerEdge, thickRoof } from "@/lib/paths";
import { curveAt } from "@/lib/pointer";
import { BOTTOM, TOP, trendLayout, type TrendData } from "@/lib/trendLayout";
import { MomentPins, PIN } from "./MomentPins";
import { MorphPath } from "./MorphPath";
import { StretchReading } from "./StretchReading";
import { TrendPointer } from "./TrendPointer";

interface SurfaceProps extends TrendData {
  onPick?: (id: string) => void;
  /** Lets a person drag over a part and read what it comes to. */
  reading?: Reading;
  /** Things that happened, pinned above the plot. The row is kept even while there are none. */
  moments?: readonly PlacedMoment[];
  tips: Tips;
  width: number;
  height: number;
}

/** The drawing itself, which the pointer never renders again: that is TrendPointer's part. */
export function TrendSurface(props: SurfaceProps) {
  const { kind, labels, series, reference, range, format, onPick, reading, moments, tips, width, height } = props;
  const fade = useId();
  const [drawnCount, setDrawnCount] = useState({ count: 0, hasChanged: false });
  if (width && labels.length && labels.length !== drawnCount.count) setDrawnCount({ count: labels.length, hasChanged: drawnCount.count > 0 });
  // Laid out before the early return, as the hook needs it: trendLayout copes with no width and no points.
  const { ticks, axis, left, right, x, y, lines, floors, band, last, nameAt, nameY, named, referenceAt } = trendLayout(props, width, height);
  const [said, setSaid] = useState("");
  const count = labels.length;
  const values = series.map((entry) => entry.values);
  const stretch = useStretch({ labels, x, left, right, words: (ends) => (reading ? stripTexts(values, ends, count, reading, format) : []) });
  const tell = (ends: readonly [number, number] | null) =>
    reading && setSaid(stretchSaid(values, ends ?? [0, count - 1], reading, format, series.map((entry) => entry.label)));
  const canRead = reading !== undefined && count > 1;
  const box = { height, marginTop: moments ? PIN : 0 };
  const strip = reading ? (
    <StretchReading
      ref={stretch.strip}
      reading={reading}
      series={series}
      format={format}
      isChosen={stretch.kept !== null}
      onClear={() => {
        stretch.keep(null);
        tell(null);
        stretch.box.current?.querySelector<HTMLElement>("[tabindex='0']")?.focus({ preventScroll: true });
      }}
    />
  ) : null;
  const veil = (name: string) => <span aria-hidden className={`stretch stretch-${name}`} style={{ top: TOP, bottom: BOTTOM }} />;
  // The strip and the plot keep their room before the first measurement.
  if (!width || !count)
    return (
      <>
        {strip}
        <div style={box} />
      </>
    );

  const rowsAt = (index: number) => [
    ...series.map((entry) => ({ label: entry.label, value: formatAs(format, entry.values[index] ?? null), color: entry.color })),
    // A narrow tooltip may break the range at "to", never between an amount and its unit.
    ...(range ? [{ label: range.label, value: [range.low, range.high].map((edge) => formatAs(format, edge[index] ?? null).replaceAll(" ", "\u00a0")).join(" to ") }] : []),
    ...(reference ? [{ label: reference.label, value: formatAs(format, reference.value) }] : []),
  ];
  /** False where a stacked layer is worth nothing: a dot there would sit on the layer below in the wrong colour. */
  const shows = (which: number, index: number) => kind !== "stack" || hasThickness(lines[which][index], floors[which][index]);

  const names = named
    ? series.flatMap((entry, which) => {
        const [mark, at] = [nameAt[which], nameY[which]];
        return mark === null || at === null ? [] : [{ entry, mark, at }];
      })
    : [];
  const drawn = series.map((entry, which) => ({
    id: entry.id,
    color: entry.color,
    points: lines[which].map((point, index) => (shows(which, index) ? point : null)),
    curve: curveAt(lines[which]),
  }));

  return (
    <>
      {strip}
      <div ref={stretch.box} className="relative" style={box}>
      {canRead ? veil("wash") : null}
      <svg width={width} height={height} aria-hidden className="relative block overflow-visible text-micro">
        {kind === "area" && series[0] ? (
          // Pinned to the plot, not to the shape, so the colour does not pump while the shape glides. `x2` must be 0.
          <linearGradient id={fade} gradientUnits="userSpaceOnUse" x1={0} x2={0} y1={TOP} y2={height - BOTTOM}>
            {fillStops(TOP, y(0), height - BOTTOM).map((stop, index) => (
              <stop key={index} offset={stop.offset} stopColor={cssVar(series[0].color)} stopOpacity={stop.opacity} />
            ))}
          </linearGradient>
        ) : null}
        {ticks.map((tick) => (
          <g key={tick.value} className="glide" style={{ transform: `translateY(${y(tick.value)}px)` }}>
            <line x1={left} x2={right} y1={0} y2={0} stroke={tick.value === 0 ? "var(--border-strong)" : "var(--border-subtle)"} shapeRendering="crispEdges" />
            <text x={left - 8} y={4} textAnchor="end" fill="var(--text-muted)">
              {tick.text}
            </text>
          </g>
        ))}
        <g className="draw-x">
          {band ? <MorphPath top={band.high} bottom={band.low} width={width} fill={cssVar(series[0]?.color ?? "series-1")} fillOpacity={0.16} /> : null}
          {series.map((entry, which) => {
            const points = lines[which];
            const few = points.filter(Boolean).length <= 12;
            const solid = edgeOf(entry.color);
            return (
              <g key={entry.id} data-color={entry.color}>
                {kind === "line" ? null : (
                  <MorphPath top={points} bottom={floors[which]} width={width} fill={kind === "area" ? `url(#${fade})` : cssVar(entry.color)} fillOpacity={kind === "area" ? 1 : 0.2} />
                )}
                <MorphPath
                  top={kind === "stack" ? thickRoof(points, floors[which]) : points}
                  d={kind === "stack" ? layerEdge(points, floors[which]) : undefined}
                  width={width}
                  fill="none"
                  stroke={solid}
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  strokeDasharray={entry.dashed ? "5 5" : undefined}
                />
                {/* Every point of a short series; of a long one, only those with no line to show them. The count is in the
                    key: with one point more, a dot must not slide sideways off its line. */}
                {points.map((point, index) =>
                  point && index !== last[which] && shows(which, index) && (few || (!points[index - 1] && !points[index + 1])) ? <circle key={`${points.length}:${index}`} className={drawnCount.hasChanged ? "move dot-late" : "move"} cx={point.x} cy={point.y} r={3} fill={solid} /> : null,
                )}
              </g>
            );
          })}
        </g>
        {/* After every fill, or the layer above cuts the dot in half. A stack's end dot sits in the middle of its layer. */}
        {series.map((entry, which) => {
          const end = lines[which][last[which]];
          const at = kind === "stack" ? nameAt[which] : end?.y;
          return end && typeof at === "number" && shows(which, last[which]) ? <circle key={entry.id} data-color={entry.color} className="move draw-end" cx={end.x} cy={at} r={4} fill={edgeOf(entry.color)} stroke="var(--bg-panel)" strokeWidth={2} /> : null;
        })}
        {reference && referenceAt ? (
          <g className="glide" style={{ transform: `translateY(${y(reference.value)}px)` }}>
            <line x1={left} x2={right} y1={0} y2={0} stroke="var(--text-muted)" strokeDasharray="4 4" />
            <text x={referenceAt.x} y={referenceAt.y - y(reference.value)} fill="var(--text-secondary)" stroke="var(--bg-panel)" strokeWidth={4} paintOrder="stroke">
              {reference.label}
            </text>
          </g>
        ) : null}
        {/* A name that had to move to make room is joined to its mark. */}
        {names.map(({ entry, mark, at }) =>
          Math.abs(at - mark) > 1 ? (
            <MorphPath key={entry.id} data-color={entry.color} className="draw-end" top={[{ x: right + 4, y: mark }, { x: right + 10, y: at }]} width={width} fill="none" stroke="var(--border-strong)" />
          ) : null,
        )}
      </svg>
      {canRead ? (
        <>
          {veil("before")}
          {veil("after")}
          {veil("first")}
          {veil("last")}
        </>
      ) : null}
      <TrendPointer labels={labels} lines={drawn} printed={axis} xAt={x} left={left} right={right} width={width} height={height} rowsAt={rowsAt} onPick={onPick} stretch={canRead ? stretch : undefined} tell={tell}>
        {/* HTML and above the overlay, so a name can be pointed at and focused to raise its series. */}
        {names.map(({ entry, at }) => (
          <span
            key={entry.id}
            data-legend={entry.color}
            data-color={entry.color}
            tabIndex={0}
            className="glide draw-end absolute flex min-h-6 items-center whitespace-nowrap rounded-sm text-micro text-secondary"
            style={{ left: right + 12, top: 0, transform: `translateY(calc(${at}px - 50%))` }}
          >
            {entry.label}
          </span>
        ))}
      </TrendPointer>
      {moments ? <MomentPins placed={moments} x={x} width={width} depth={height - BOTTOM} tips={tips} /> : null}
      </div>
      <span className="sr-only" aria-live="polite">
        {said}
      </span>
    </>
  );
}
