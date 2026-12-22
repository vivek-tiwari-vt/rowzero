import { Checkbox } from "@/components/ui/Checkbox";
import { DataCell, DataRow, DataTable, type DataColumn } from "@/components/ui/DataTable";
import { Input } from "@/components/ui/Input";
import { Radio } from "@/components/ui/Radio";
import type { ColumnProfile } from "@/lib/api/types";
import { MAX_LEVERS, type Action, type Draft } from "@/lib/connectDraft";
import { pct } from "@/lib/format";

const KIND: Record<ColumnProfile["kind"], string> = { id: "An id", numeric: "Numbers", categorical: "A few names", timestamp: "Times", free_text: "Free text" };
const PERSONAL: Record<NonNullable<ColumnProfile["pii_kind"]>, string> = { email: "Email, hidden", phone: "Phone, hidden", ssn: "ID number, hidden", card: "Card number, hidden" };

const COLUMNS: DataColumn[] = [
  { key: "name", label: "Column" },
  { key: "meaning", label: "What it means" },
  { key: "holds", label: "Holds" },
  { key: "empty", label: "Empty", align: "right" },
  { key: "personal", label: "Personal details" },
  { key: "target", label: "Work this out" },
  { key: "value", label: "Money" },
  { key: "lever", label: "A fix can change it" },
];

/** What each column is, and what it is for. A column with personal details is hidden on the server and cannot be switched. */
export function ColumnTable({ draft, dispatch }: { draft: Draft; dispatch: (action: Action) => void }) {
  const full = Object.keys(draft.levers).length >= MAX_LEVERS;
  return (
    <DataTable caption="Columns of your data" columns={COLUMNS}>
      {draft.columns.map((column) => {
        const marked = column.name in draft.levers;
        const isTarget = draft.target === column.name;
        return (
          <DataRow key={column.name}>
            <DataCell className="text-primary">
              <span className="block max-w-menu truncate" title={column.name}>
                {column.name}
              </span>
            </DataCell>
            <DataCell>
              <Input aria-label={`What ${column.name} means`} className="w-badge" value={column.description} onChange={(event) => dispatch({ type: "describe", column: column.name, text: event.target.value })} />
            </DataCell>
            <DataCell>{KIND[column.kind]}</DataCell>
            <DataCell align="right">{pct(column.null_rate)}</DataCell>
            <DataCell>{column.pii_kind ? PERSONAL[column.pii_kind] : "None found"}</DataCell>
            <DataCell>
              <Radio name="target" label={`Work out ${column.name}`} checked={isTarget} onChange={() => dispatch({ type: "target", column: column.name })} />
            </DataCell>
            <DataCell>
              {column.kind === "numeric" && !isTarget ? <Radio name="value" label={`${column.name} holds the money`} checked={draft.valueColumn === column.name} onChange={() => dispatch({ type: "value", column: column.name })} /> : null}
            </DataCell>
            <DataCell>
              {marked || (column.lever_candidate && !isTarget) ? <Checkbox label={`A fix can change ${column.name}`} checked={marked} disabled={!marked && full} onChange={() => dispatch({ type: "lever", column: column.name })} /> : null}
            </DataCell>
          </DataRow>
        );
      })}
    </DataTable>
  );
}
