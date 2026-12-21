import { Checkbox } from "@/components/ui/Checkbox";
import { DataCell, DataRow, DataTable, type DataColumn } from "@/components/ui/DataTable";
import { Pill } from "@/components/ui/Pill";
import { Radio } from "@/components/ui/Radio";
import type { ColumnProfile } from "@/lib/api/types";
import { MAX_LEVERS, type Action, type Draft } from "@/lib/connectDraft";
import { integer } from "@/lib/format";

const KIND: Record<ColumnProfile["kind"], string> = {
  id: "Identifier",
  numeric: "Number",
  categorical: "Category",
  timestamp: "Timestamp",
  free_text: "Text",
};

export function SchemaTable({ draft, dispatch }: { draft: Draft; dispatch: (action: Action) => void }) {
  const full = Object.keys(draft.levers).length >= MAX_LEVERS;
  const anyPii = draft.columns.some((column) => column.pii_kind);
  const columns: DataColumn[] = [
    { key: "name", label: "Column" },
    { key: "kind", label: "Type" },
    { key: "values", label: "Values", align: "right" },
    ...(anyPii ? [{ key: "mask", label: "Personal data" }] : []),
    { key: "target", label: "Target" },
    { key: "value", label: "Value at risk" },
    { key: "lever", label: "Lever" },
  ];
  return (
    <DataTable caption="Columns of the data" columns={columns}>
      {draft.columns.map((column) => {
        const marked = column.name in draft.levers;
        const isTarget = draft.target === column.name;
        return (
          <DataRow key={column.name}>
            <DataCell className="font-mono text-dense text-primary">{column.name}</DataCell>
            <DataCell className="text-secondary">{KIND[column.kind]}</DataCell>
            <DataCell align="right" className="text-secondary">
              {integer(column.cardinality)}
            </DataCell>
            {anyPii ? (
              <DataCell>
                {column.pii_kind ? (
                  <span className="inline-flex items-center gap-2">
                    <span className="text-dense text-secondary">{column.pii_kind}</span>
                    <Pill>masked</Pill>
                  </span>
                ) : null}
              </DataCell>
            ) : null}
            <DataCell>
              <Radio name="target" label={`Target column ${column.name}`} checked={isTarget} onChange={() => dispatch({ type: "target", column: column.name })} />
            </DataCell>
            <DataCell>
              {column.kind === "numeric" && !isTarget ? (
                <Radio name="value" label={`Value-at-risk column ${column.name}`} checked={draft.valueColumn === column.name} onChange={() => dispatch({ type: "value", column: column.name })} />
              ) : null}
            </DataCell>
            <DataCell>
              {marked || (column.lever_candidate && !isTarget) ? (
                <Checkbox label={`Lever column ${column.name}`} checked={marked} disabled={!marked && full} onChange={() => dispatch({ type: "lever", column: column.name })} />
              ) : null}
            </DataCell>
          </DataRow>
        );
      })}
    </DataTable>
  );
}
