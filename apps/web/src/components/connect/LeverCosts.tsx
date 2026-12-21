import { DataCell, DataRow, DataTable, type DataColumn } from "@/components/ui/DataTable";
import { Input } from "@/components/ui/Input";
import type { Action, Draft } from "@/lib/connectDraft";
import { costOf } from "@/lib/connectDraft";
import { AddOption } from "./AddOption";
import { Group } from "./Group";

const COLUMNS: DataColumn[] = [
  { key: "option", label: "Option" },
  { key: "cost", label: "Cost", align: "right" },
];

/** Each marked lever column as a small table: its options and a unit cost per option. */
export function LeverCosts({ draft, dispatch }: { draft: Draft; dispatch: (action: Action) => void }) {
  const marked = Object.entries(draft.levers);
  if (marked.length === 0) return null;
  const note =
    draft.kind === "table"
      ? "What it costs to move a row to each option. A blank cost is $0. The options are the column's values in the file."
      : "What it costs to move a row to each option. A blank cost is $0. The options are the values in the sample rows; add any the rows do not show.";
  return (
    <Group title="Unit costs" note={note}>
      <div className="flex flex-col gap-4">
        {marked.map(([name, options]) => {
          const column = draft.columns.find((item) => item.name === name);
          return (
            <div key={name} className="flex flex-col">
              <p className="min-h-control font-mono text-base text-primary">{name}</p>
              <DataTable caption={`Unit costs for ${name}`} columns={COLUMNS}>
                {options.map((option) => (
                  <DataRow key={String(option.value)}>
                    <DataCell className="font-mono text-dense text-secondary">{String(option.value)}</DataCell>
                    <DataCell align="right">
                      <Input
                        aria-label={`Unit cost of ${name} ${option.value}, in dollars`}
                        aria-invalid={costOf(option.cost) === null || undefined}
                        inputMode="decimal"
                        placeholder="$0"
                        className="num w-badge text-right"
                        value={option.cost}
                        onChange={(event) => dispatch({ type: "cost", column: name, value: option.value, text: event.target.value })}
                      />
                    </DataCell>
                  </DataRow>
                ))}
              </DataTable>
              {draft.kind === "image" && column ? <AddOption column={column} onAdd={(value) => dispatch({ type: "option", column: name, value })} /> : null}
            </div>
          );
        })}
      </div>
    </Group>
  );
}
