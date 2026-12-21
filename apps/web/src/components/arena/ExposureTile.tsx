import { StackedBar } from "@/components/charts/StackedBar";
import { Tile } from "@/components/ui/Tile";
import type { ArenaSummary } from "@/lib/api/types";
import { LANES } from "@/lib/arena";
import { exposureSegments } from "@/lib/chartData";
import { integer } from "@/lib/format";
import { LaneDot } from "./LaneDot";

/** Dollars at risk the lane caught and missed on the test rows, one bar per lane. */
export function ExposureTile({ summary, note }: { summary: ArenaSummary | null; note: string | null }) {
  return (
    <Tile title="Exposure caught and missed" scope={summary ? `${integer(summary.test_row_count)} test rows` : undefined}>
      {summary === null ? (
        <StackedBar segments={[]} label="Exposure caught and missed per lane" empty={note} />
      ) : (
        <ul className="flex flex-col gap-4">
          {LANES.map(({ id, name }) => {
            const metrics = summary.lanes.find((entry) => entry.lane === id);
            return (
              <li key={id} className="flex flex-col gap-1">
                <p className="flex items-center gap-2 text-dense text-secondary">
                  <LaneDot lane={id} />
                  {name}
                </p>
                {metrics?.status === "completed" ? (
                  <StackedBar segments={exposureSegments(metrics)} label={`${name} exposure caught and missed`} />
                ) : (
                  <p className="text-dense text-muted">{metrics ? "Skipped" : "Not reported"}</p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Tile>
  );
}
