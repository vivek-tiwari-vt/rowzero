"use client";

import { useId } from "react";
import { Area, AreaChart, CartesianGrid, Customized, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { spreadLabels } from "@/lib/arena";
import type { Tip } from "@/lib/chartData";
import { cssVar } from "@/lib/palette";
import { yScale } from "@/lib/yAxis";
import { A11yTable } from "./A11yTable";
import { axisWidth, TICK } from "./axis";
import { ChartLegend } from "./ChartLegend";
import { ChartShell } from "./ChartShell";
import { TipCard } from "./ChartTooltip";
import { useDrawIn } from "./useDrawIn";

export type TrendRow = Record<string, number | string | null | undefined>;

export interface TrendSeries {
  key: string;
  name: string;
  /** Token key of the line and fill, for example `lane-rowzero`. */
  token: string;
  /** SVG dash pattern for a line that must differ without colour. */
  dash?: string;
}

export interface TrendProps<T extends TrendRow> {
  rows: T[];
  /** Field holding the x value of a row. */
  xKey: string;
  series: readonly TrendSeries[];
  /** Figures on the y axis and in the tooltip. */
  format: (value: number) => string;
  /** First line of the tooltip. */
  titleOf: (row: T) => string;
  extraRows?: (row: T) => Tip["rows"];
  /** Figures on the x axis; leave out to hide the axis. */
  xFormat?: (value: number) => string;
  xDomain?: readonly [number | "dataMin", number | "dataMax"];
  /** Exact x positions to label, for an axis whose values are a few set steps. */
  xTicks?: readonly number[];
  yDomain?: readonly [number | "auto", number | "auto"];
  /** A vertical line at its true x, labelled. */
  reference?: { x: number; label: string; token: string };
  /** `measured` draws a marker on every point that has a value; `none` draws none unless `markerToken` gives one. */
  markers?: "measured" | "none";
  markerToken?: (row: T) => string | null;
  /** Gradient under the line, series colour to transparent. */
  fill: boolean;
  label: string;
  /** Column heading of the x field in the hidden table. */
  xCaption: string;
  height?: number;
  live?: boolean;
  empty?: string | null;
}

interface Scale {
  scale: (value: number) => number;
}

interface EndLabelsProps<T extends TrendRow> {
  xAxisMap?: Record<string, Scale>;
  yAxisMap?: Record<string, Scale>;
  rows: T[];
  xKey: string;
  series: readonly TrendSeries[];
  bottom: number;
}

const LABEL_GAP = 14;

/** Each series' name at its line end, spread so two never overlap. Recharts injects the axis maps. */
function EndLabels<T extends TrendRow>({ xAxisMap, yAxisMap, rows, xKey, series, bottom }: EndLabelsProps<T>) {
  const x = xAxisMap && Object.values(xAxisMap)[0];
  const y = yAxisMap && Object.values(yAxisMap)[0];
  if (!x || !y) return null;
  const ends = series.flatMap(({ key, name }) => {
    const row = rows.findLast((candidate) => typeof candidate[key] === "number");
    const value = row?.[key];
    const at = row?.[xKey];
    return typeof value === "number" && typeof at === "number" ? [{ key, name, x: x.scale(at), y: y.scale(value) }] : [];
  });
  const placed = spreadLabels(ends.map((end) => end.y + 4), LABEL_GAP, 8, bottom);
  return (
    <g>
      {ends.map((end, index) => (
        <text key={end.key} x={end.x + 8} y={placed[index]} fontSize={11} fontWeight={500} fill="var(--text-secondary)">
          {end.name}
        </text>
      ))}
    </g>
  );
}

interface RowTipProps<T> {
  active?: boolean;
  payload?: { payload: T }[];
  build: (row: T) => Tip;
}

function RowTip<T>({ active, payload, build }: RowTipProps<T>) {
  const row = payload?.[0]?.payload;
  return active && row ? <TipCard tip={build(row)} /> : null;
}

const AXIS_BOTTOM = 24;

/** The one Recharts chart behind LineTrend and AreaTrend: dotted horizontal grid, 2 px lines, crosshair and tooltip, legend and end labels. */
export function Trend<T extends TrendRow>({
  rows,
  xKey,
  series,
  format,
  titleOf,
  extraRows,
  xFormat,
  xDomain,
  xTicks,
  yDomain,
  reference,
  markers = "none",
  markerToken,
  fill,
  label,
  xCaption,
  height = 176,
  live = false,
  empty,
}: TrendProps<T>) {
  const animate = useDrawIn(live);
  const gradient = useId().replace(/[^a-zA-Z0-9]/g, "");
  const fmt = (value: number) => format(value);
  const xFmt = xFormat ? (value: number) => xFormat(value) : undefined;
  const drawn = series.filter(({ key }) => rows.some((row) => typeof row[key] === "number"));
  const known = rows.flatMap((row) => drawn.flatMap(({ key }) => (typeof row[key] === "number" ? [row[key] as number] : [])));
  const scale = yScale(known.length > 0 ? Math.min(...known) : 0, known.length > 0 ? Math.max(...known) : 1, yDomain ?? [0, "auto"]);
  const labelled = drawn.length >= 2 && drawn.length <= 4;
  const right = labelled ? 12 + Math.ceil(6.2 * Math.max(...drawn.map((entry) => entry.name.length))) : 8;
  const build = (row: T): Tip => ({
    title: titleOf(row),
    rows: [
      ...drawn.map(({ key, name, token }) => {
        const value = row[key];
        return { label: name, value: typeof value === "number" ? fmt(value) : "not measured", token };
      }),
      ...(extraRows?.(row) ?? []),
    ],
  });

  return (
    <ChartShell
      label={label}
      empty={empty}
      height={height}
      table={
        <A11yTable
          caption={label}
          head={[xCaption, ...series.map((entry) => entry.name)]}
          rows={rows.map((row) => [String(row[xKey] ?? ""), ...series.map(({ key }) => (typeof row[key] === "number" ? fmt(row[key] as number) : null))])}
        />
      }
    >
      {drawn.length >= 2 ? <ChartLegend items={drawn.map(({ name, token }) => ({ label: name, token }))} /> : null}
      <ResponsiveContainer width="100%" height={height} initialDimension={{ width: 320, height }}>
        <AreaChart data={rows} margin={{ top: 8, right, bottom: 0, left: 0 }}>
          {fill ? <defs>
            {series.map(({ key, token }) => (
              <linearGradient key={key} id={`${gradient}-${key}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={cssVar(token)} stopOpacity={0.32} />
                <stop offset="100%" stopColor={cssVar(token)} stopOpacity={0} />
              </linearGradient>
            ))}
          </defs> : null}
          <CartesianGrid vertical={false} stroke="var(--border-subtle)" strokeDasharray="2 4" />
          <XAxis
            dataKey={xKey}
            type="number"
            domain={xDomain ? [xDomain[0], xDomain[1]] : ["dataMin", "dataMax"]}
            ticks={xTicks ? [...xTicks] : undefined}
            hide={xFormat === undefined}
            tickFormatter={xFmt}
            allowDecimals={false}
            tick={TICK}
            tickLine={false}
            axisLine={{ stroke: "var(--border-strong)" }}
          />
          <YAxis width={axisWidth(scale.ticks.map(fmt))} domain={scale.domain} ticks={scale.ticks} tickFormatter={fmt} tick={TICK} tickLine={false} axisLine={false} />
          {reference ? (
            <ReferenceLine x={reference.x} stroke={cssVar(reference.token)} strokeDasharray="4 4" label={{ value: reference.label, position: "insideTopLeft", fill: "var(--text-secondary)", fontSize: 11 }} />
          ) : null}
          <Tooltip content={<RowTip build={build} />} cursor={{ stroke: "var(--border-strong)", strokeWidth: 1 }} isAnimationActive={false} wrapperStyle={{ outline: "none", zIndex: 50 }} />
          {drawn.map(({ key, token, dash }) => (
            <Area
              key={key}
              dataKey={key}
              type="linear"
              stroke={cssVar(token)}
              strokeWidth={2}
              strokeDasharray={dash}
              fill={fill ? `url(#${gradient}-${key})` : "none"}
              dot={
                markers === "none" && !markerToken
                  ? false
                  : (props: { key?: string; cx?: number; cy?: number; value?: unknown; payload?: T }) => {
                      const color = markerToken && props.payload ? markerToken(props.payload) : markers === "measured" ? token : null;
                      return color && typeof props.cx === "number" && typeof props.cy === "number" && typeof props.value === "number" ? (
                        <circle key={props.key} cx={props.cx} cy={props.cy} r={4} fill={cssVar(color)} />
                      ) : (
                        <g key={props.key} />
                      );
                    }
              }
              activeDot={{ r: 4, fill: cssVar(token), stroke: "none" }}
              connectNulls={false}
              isAnimationActive={animate}
              animationDuration={300}
              animationEasing="ease-out"
            />
          ))}
          {labelled ? <Customized component={<EndLabels rows={rows} xKey={xKey} series={drawn} bottom={height - AXIS_BOTTOM} />} /> : null}
        </AreaChart>
      </ResponsiveContainer>
    </ChartShell>
  );
}
