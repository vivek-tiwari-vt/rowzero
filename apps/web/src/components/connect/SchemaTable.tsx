import { AlignLeft, Clock, EyeOff, Hash, KeyRound, Tags, type LucideIcon } from "lucide-react";
import { BarRows } from "@/components/charts/old/BarRows";
import { Checkbox } from "@/components/ui/Checkbox";
import { Chip } from "@/components/ui/Chip";
import { DataCell, DataRow, DataTable, type DataColumn } from "@/components/ui/DataTable";
import { Radio } from "@/components/ui/Radio";
import { columnQualityBars } from "@/lib/chartData";
import type { ColumnProfile } from "@/lib/api/types";
import { MAX_LEVERS, type Action, type Draft } from "@/lib/connectDraft";

const KIND: Record<ColumnProfile["kind"], { label: string; icon: LucideIcon }> = {
  id: { label: "Identifier", icon: KeyRound },
  numeric: { label: "Number", icon: Hash },
  categorical: { label: "Category", icon: Tags },
  timestamp: { label: "Timestamp", icon: Clock },
  free_text: { label: "Text", icon: AlignLeft },
};

const COLUMNS: DataColumn[] = [
  { key: "name", label: "Column" },
  { key: "kind", label: "Type" },
  { key: "quality", label: "Empty and distinct" },
  { key: "target", label: "Target" },
  { key: "value", label: "Value at risk" },
  { key: "lever", label: "Lever" },
];

/** The profiled columns. A column the server masks says so and has no switch. */
export function SchemaTable({ draft, dispatch }: { draft: Draft; dispatch: (action: Action) => void }) {
  const full = Object.keys(draft.levers).length >= MAX_LEVERS;
  return (
    <DataTable caption="Columns of the data" columns={COLUMNS} className="fade-x -mx-4 px-4">
      {draft.columns.map((column) => {
        const marked = column.name in draft.levers;
        const isTarget = draft.target === column.name;
        const kind = KIND[column.kind];
        return (
          <DataRow key={column.name}>
            <DataCell className="font-mono text-dense text-primary">
              <span className="block max-w-menu truncate" title={column.name}>
                {column.name}
              </span>
            </DataCell>
            <DataCell>
              <span className="flex flex-col items-start gap-1 py-1">
                <Chip icon={kind.icon} className="bg-subtle text-secondary">
                  {kind.label}
                </Chip>
                {column.pii_kind ? (
                  <Chip icon={EyeOff} tone="safe">
                    Masked {column.pii_kind}
                  </Chip>
                ) : null}
              </span>
            </DataCell>
            <DataCell>
              <BarRows rows={columnQualityBars(column, draft.rowCount)} max={1} label={`Quality of ${column.name}`} />
            </DataCell>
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
