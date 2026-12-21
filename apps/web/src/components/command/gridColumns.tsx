import { createColumnHelper } from "@tanstack/react-table";
import type { Decision, Lever, SchemaProfile } from "@/lib/api/types";
import { OOD_WIDTH, PREDICTION_WIDTH, QUANTILE_WIDTH, RESCUE_WIDTH, ROW_WIDTH, STATE_WIDTH, type GridLayout } from "@/lib/gridLayout";
import type { SeriesKey } from "@/lib/palette";
import { OodCell, PredictionCell, QuantileCell, RescueCell, RowCell, SignalsCell, StateCell } from "./gridCells";

export interface GridContext {
  profile: SchemaProfile;
  levers: Lever[];
  valueColumn: string;
  oodThreshold: number;
  hasQuantiles: boolean;
  policyText: string;
  /** Class identity of the policy's classes (docs/03 2.1). */
  identity: Readonly<Record<string, SeriesKey>>;
  /** Pixels available to the Signals cell; 0 while unmeasured. */
  signalsWidth: number;
  /** The largest Net ΔEV magnitude among the loaded rows: the scale of the delta chips. */
  deltaScale: number;
  /** How many rows that scale was taken over. */
  loaded: number;
}

/** Columns that hold figures; their header and cells are right-aligned. */
export const RIGHT_ALIGNED = new Set(["quantiles", "ood", "rescue"]);

/** The column that takes the leftover width: Signals, or Rescue once Signals is left out. */
export const flexibleColumn = (layout: GridLayout) => (layout.signals ? "signals" : "rescue");

const helper = createColumnHelper<Decision>();

export function buildColumns(context: GridContext, layout: GridLayout) {
  const columns = [
    helper.display({ id: "row", header: "Row", size: ROW_WIDTH, cell: ({ row }) => <RowCell decision={row.original} /> }),
    ...(layout.signals
      ? [
          helper.display({
            id: "signals",
            header: "Signals",
            size: 0,
            cell: ({ row }) => (
              <SignalsCell decision={row.original} profile={context.profile} levers={context.levers} valueColumn={context.valueColumn} policyText={context.policyText} width={context.signalsWidth} />
            ),
          }),
        ]
      : []),
    helper.display({ id: "prediction", header: "Prediction", size: PREDICTION_WIDTH, cell: ({ row }) => <PredictionCell decision={row.original} identity={context.identity} /> }),
    ...(layout.quantiles
      ? [helper.display({ id: "quantiles", header: "P50 / P90", size: QUANTILE_WIDTH, cell: ({ row }) => <QuantileCell decision={row.original} /> })]
      : []),
    helper.display({
      id: "ood",
      header: "OOD",
      size: OOD_WIDTH,
      cell: ({ row }) => <OodCell decision={row.original} threshold={context.oodThreshold} />,
    }),
    helper.display({
      id: "rescue",
      header: "Rescue",
      size: RESCUE_WIDTH,
      cell: ({ row }) => <RescueCell decision={row.original} deltaScale={context.deltaScale} loaded={context.loaded} />,
    }),
    helper.display({ id: "state", header: "State", size: STATE_WIDTH, cell: ({ row }) => <StateCell decision={row.original} /> }),
  ];
  return columns;
}
