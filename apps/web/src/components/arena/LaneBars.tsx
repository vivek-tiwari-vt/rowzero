import { cn } from "@/lib/cn";
import { LANES, type ArenaLane } from "@/lib/arena";
import { ChartFrame } from "./ChartFrame";

interface Props {
  title: string;
  /** Null is a figure the API did not report: it is written, never drawn. */
  values: Record<ArenaLane, number | null> | null;
  format: (value: number) => string;
  missing: string;
  /** Written instead of the bars when every lane is null. */
  none?: string;
}

/** One figure per lane, so three horizontal bars with the figure as the label. */
export function LaneBars({ title, values, format, missing, none }: Props) {
  const largest = values ? Math.max(0, ...LANES.map(({ id }) => values[id] ?? 0)) : 0;
  const table = (
    <tbody>
      {LANES.map(({ id, name }) => (
        <tr key={id}>
          <th scope="row">{name}</th>
          <td>{values?.[id] == null ? missing : format(values[id])}</td>
        </tr>
      ))}
    </tbody>
  );
  return (
    <ChartFrame title={title} table={table}>
      {values && none && LANES.every(({ id }) => values[id] === null) ? (
        <p className="max-w-prose text-base text-secondary">{none}</p>
      ) : values ? (
        <ul className="flex flex-col gap-3">
          {LANES.map(({ id, name }) => {
            const value = values[id];
            const own = id === "rowzero_gpu";
            return (
              <li key={id} className="flex items-center gap-3">
                <span className={cn("w-1/3 shrink-0 text-base", own ? "font-medium text-primary" : "text-secondary")}>{name}</span>
                <div className="h-2 flex-1 rounded-sm bg-subtle">
                  {value === null || largest === 0 ? null : (
                    <div className={cn("h-full rounded-sm", own ? "bg-accent" : "bg-muted")} style={{ width: `${(value / largest) * 100}%` }} />
                  )}
                </div>
                <span className={cn("num w-1/4 shrink-0 text-right text-base", value === null ? "text-muted" : own ? "font-semibold text-primary" : "text-secondary")}>
                  {value === null ? missing : format(value)}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-base text-muted">Shown when the run finishes.</p>
      )}
    </ChartFrame>
  );
}
