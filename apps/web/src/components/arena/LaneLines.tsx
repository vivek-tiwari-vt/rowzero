"use client";

import { CartesianGrid, Customized, Line, LineChart, ReferenceLine, ResponsiveContainer, XAxis, YAxis } from "recharts";
import { LANES, spreadLabels, type ArenaLane, type ChartRow } from "@/lib/arena";
import { ChartFrame } from "./ChartFrame";

const STYLE: Record<ArenaLane, { stroke: string; width: number; dash: string | undefined }> = {
  rowzero_gpu: { stroke: "var(--text-primary)", width: 2, dash: undefined },
  cold_start_xgboost: { stroke: "var(--text-muted)", width: 1.5, dash: "6 4" },
  csv_prompt_llm: { stroke: "var(--text-muted)", width: 1.5, dash: "2 3" },
};

const LABEL_GAP = 14;
const HEIGHT = 208;
const AXIS_BOTTOM = 30;

const TICK = { fill: "var(--text-muted)", fontSize: 11, style: { fontVariantNumeric: "tabular-nums" } } as const;

interface Scale {
  scale: (value: number) => number;
}

interface EndLabelsProps {
  xAxisMap?: Record<string, Scale>;
  yAxisMap?: Record<string, Scale>;
  rows: ChartRow[];
  lanes: readonly { id: ArenaLane; name: string }[];
  plotBottom: number;
}

/** Each lane's name at the end of its line, spread so two never overlap. The chart has no legend; Recharts injects the axis maps. */
function EndLabels({ xAxisMap, yAxisMap, rows, lanes, plotBottom }: EndLabelsProps) {
  const x = xAxisMap && Object.values(xAxisMap)[0];
  const y = yAxisMap && Object.values(yAxisMap)[0];
  if (!x || !y) return null;
  const ends = lanes.flatMap(({ id, name }) => {
    const row = rows.findLast((candidate) => candidate[id] !== undefined);
    const value = row?.[id];
    return row && value !== undefined ? [{ id, name, x: x.scale(row.done), y: y.scale(value) }] : [];
  });
  const placed = spreadLabels(ends.map((end) => end.y + 4), LABEL_GAP, 8, plotBottom);
  return (
    <g>
      {ends.map((end, i) => (
        <text key={end.id} x={end.x + 8} y={placed[i]} fontSize={11} fontWeight={end.id === "rowzero_gpu" ? 600 : 400} fill={end.id === "rowzero_gpu" ? "var(--text-primary)" : "var(--text-secondary)"}>
          {end.name}
        </text>
      ))}
    </g>
  );
}

interface Props {
  title: string;
  rows: ChartRow[];
  total: number;
  zeroDayStart: number | null;
  domain: [number, number] | undefined;
  format: (value: number) => string;
}

export function LaneLines({ title, rows, total, zeroDayStart, domain, format }: Props) {
  const lanes = LANES.filter(({ id }) => rows.some((row) => row[id] !== undefined));
  const final = rows.at(-1);
  const longest = Math.max(0, ...rows.flatMap((row) => LANES.map(({ id }) => row[id]).filter((v): v is number => v !== undefined).map((v) => format(v).length)), ...(domain ? domain.map((v) => format(v).length) : []));
  const axisWidth = 16 + 7 * longest;
  const table = (
    <>
      <thead>
        <tr>
          <th scope="col">Rows done</th>
          {lanes.map(({ id, name }) => (
            <th key={id} scope="col">
              {name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {final ? (
          <tr>
            <th scope="row">{final.done}</th>
            {lanes.map(({ id }) => {
              const value = rows.findLast((row) => row[id] !== undefined)?.[id];
              return <td key={id}>{value === undefined ? "" : format(value)}</td>;
            })}
          </tr>
        ) : null}
      </tbody>
    </>
  );
  return (
    <ChartFrame title={title} table={table}>
      <ResponsiveContainer width="100%" height={HEIGHT}>
        <LineChart data={rows} margin={{ top: 8, right: 136, bottom: 0, left: 0 }}>
          <CartesianGrid stroke="var(--border-subtle)" vertical={false} />
          <XAxis dataKey="done" type="number" domain={[0, total || "dataMax"]} allowDecimals={false} tick={TICK} tickLine={false} axisLine={{ stroke: "var(--border-strong)" }} />
          <YAxis width={axisWidth} domain={domain} tickFormatter={format} tick={TICK} tickLine={false} axisLine={false} />
          {zeroDayStart === null ? null : (
            <ReferenceLine x={zeroDayStart} stroke="var(--status-warn)" strokeDasharray="4 4" label={{ value: "zero-day shift starts", position: "insideTopLeft", fill: "var(--status-warn)", fontSize: 11 }} />
          )}
          {lanes.map(({ id }) => {
            const style = STYLE[id];
            return (
              <Line
                key={id}
                dataKey={id}
                type="linear"
                stroke={style.stroke}
                strokeWidth={style.width}
                strokeDasharray={style.dash}
                dot={{ r: 2, fill: style.stroke, stroke: style.stroke }}
                activeDot={false}
                isAnimationActive={false}
                connectNulls
              />
            );
          })}
          <Customized component={<EndLabels rows={rows} lanes={lanes} plotBottom={HEIGHT - AXIS_BOTTOM} />} />
        </LineChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}
