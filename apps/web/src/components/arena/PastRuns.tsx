import { DataCell, DataRow, DataTable, type DataColumn } from "@/components/ui/DataTable";
import { LineTrend } from "@/components/charts/old/LineTrend";
import type { TrendSeries } from "@/components/charts/old/Trend";
import { Tile } from "@/components/ui/Tile";
import type { ArenaRunRecord } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { LANES, learningCurve, runRows, score, type ArenaLane } from "@/lib/arena";
import { laneToken } from "@/lib/chartData";
import { integer, usd, utcStamp } from "@/lib/format";

const SERIES: TrendSeries[] = LANES.map(({ id, name }) => ({ key: id, name, token: laneToken[id] }));
const SHORT: Record<ArenaLane, string> = { cold_start_xgboost: "XGBoost", csv_prompt_llm: "Language model", rowzero_gpu: "RowZero" };

interface Props {
  runs: readonly ArenaRunRecord[];
  /** The run id on screen in the tiles above. */
  shown: string | null;
  onShow: (run: ArenaRunRecord) => void;
  className?: string;
}

/** Stored runs: Macro-F1 against anchor budget, and one table row per run. Choosing a row shows that run in the tiles. */
export function PastRuns({ runs, shown, onShow, className }: Props) {
  const curve = learningCurve(runs);
  const rows = runRows(runs);
  const lanes = LANES.filter(({ id }) => id !== "csv_prompt_llm" || rows.some((row) => row.lanes[id] !== null));
  const columns: DataColumn[] = [
    { key: "time", label: "Time" },
    { key: "anchors", label: "Anchors", align: "right" },
    { key: "rows", label: "Test rows", align: "right" },
    ...lanes.flatMap(({ id }) => [
      { key: `${id}-f1`, label: `${SHORT[id]} Macro-F1`, align: "right" as const },
      { key: `${id}-net`, label: `${SHORT[id]} net saved`, align: "right" as const },
    ]),
  ];

  return (
    <Tile title="Past runs" scope={`${integer(runs.length)} stored`} className={cn("min-[1180px]:col-span-2", className)}>
      <LineTrend
        rows={curve}
        xKey="anchors"
        series={SERIES}
        format={score}
        titleOf={(row) => `${integer(row.anchors)} anchors`}
        xFormat={integer}
        xTicks={curve.map((row) => row.anchors)}
        yDomain={[0, 1]}
        label="Macro-F1 of each lane against anchor budget, newest run at each budget"
        xCaption="Anchors"
      />
      <DataTable caption="Stored benchmark runs, newest first" columns={columns}>
        {rows.map((row, index) => {
          const current = row.id === shown;
          return (
            <DataRow key={row.id} className={cn("cursor-pointer hover:bg-subtle", current && "bg-subtle")} onClick={() => onShow(runs[index])}>
              <DataCell>
                <button type="button" aria-pressed={current} className="text-left text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                  {utcStamp(row.createdAt)}
                </button>
              </DataCell>
              <DataCell align="right">{integer(row.anchors)}</DataCell>
              <DataCell align="right">{integer(row.testRows)}</DataCell>
              {lanes.flatMap(({ id }) => [
                <DataCell key={`${id}-f1`} align="right">{score(row.lanes[id]?.macroF1 ?? null)}</DataCell>,
                <DataCell key={`${id}-net`} align="right">{row.lanes[id]?.net == null ? "—" : usd(row.lanes[id].net)}</DataCell>,
              ])}
            </DataRow>
          );
        })}
      </DataTable>
    </Tile>
  );
}
