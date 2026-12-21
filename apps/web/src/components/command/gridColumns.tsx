import { createColumnHelper } from "@tanstack/react-table";
import { QUANTILE_WIDTH, type GridLayout } from "@/lib/gridLayout";
import type { Decision, Lever, SchemaProfile } from "@/lib/api/types";
import { OodCell, PredictionCell, QuantileCell, RescueCell, RowCell, SignalsCell, StateCell } from "./gridCells";

export interface GridContext {
  profile: SchemaProfile;
  levers: Lever[];
  valueColumn: string;
  oodThreshold: number;
  hasQuantiles: boolean;
  policyText: string;
  /** Pixels available to the Signals cell; 0 while unmeasured. */
  signalsWidth: number;
}

/** Columns that hold figures; their header and cells are right-aligned. */
export const RIGHT_ALIGNED = new Set(["quantiles", "ood", "rescue"]);

/** The column that takes the leftover width: Signals, or Rescue once Signals is left out. */
export const flexibleColumn = (layout: GridLayout) => (layout.signals ? "signals" : "rescue");

const helper = createColumnHelper<Decision>();

export function buildColumns(context: GridContext, layout: GridLayout) {
  const columns = [
    helper.display({ id: "row", header: "Row", size: 104, cell: ({ row }) => <RowCell decision={row.original} /> }),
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
    helper.display({ id: "prediction", header: "Prediction", size: 152, cell: ({ row }) => <PredictionCell decision={row.original} /> }),
    ...(layout.quantiles
      ? [helper.display({ id: "quantiles", header: "P50 / P90", size: QUANTILE_WIDTH, cell: ({ row }) => <QuantileCell decision={row.original} /> })]
      : []),
    helper.display({
      id: "ood",
      header: "OOD",
      size: 72,
      cell: ({ row }) => <OodCell decision={row.original} threshold={context.oodThreshold} />,
    }),
    helper.display({ id: "rescue", header: "Rescue", size: 168, cell: ({ row }) => <RescueCell decision={row.original} /> }),
    helper.display({ id: "state", header: "State", size: 128, cell: ({ row }) => <StateCell decision={row.original} /> }),
  ];
  return columns;
}
