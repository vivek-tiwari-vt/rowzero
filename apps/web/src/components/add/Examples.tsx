import { DataCell, DataRow, DataTable, type DataColumn } from "@/components/ui/DataTable";
import { Select } from "@/components/ui/Select";
import { MAX_ANCHORS, MIN_ANCHORS, cellText, tagged, type Action, type Draft } from "@/lib/connectDraft";

/** A picture has no outcomes written down, so the person says how some of its rows turned out. */
export function Examples({ draft, dispatch }: { draft: Draft; dispatch: (action: Action) => void }) {
  const columns: DataColumn[] = [{ key: "tag", label: "Turned out" }, ...draft.columns.map((column): DataColumn => ({ key: column.name, label: column.name, align: column.kind === "numeric" ? "right" : "left" }))];
  const options = [{ value: "", label: "Not said" }, ...draft.classes.filter((item) => item.name.trim() !== "").map((item) => ({ value: String(item.id), label: item.name.trim() }))];
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-base font-semibold text-primary">Some examples</h3>
      <p className="max-w-prose text-dense text-secondary">
        Say how at least {MIN_ANCHORS} rows turned out, at most {MAX_ANCHORS}. It learns from these: {tagged(draft)} of {draft.rows.length} so far.
      </p>
      <DataTable caption="Rows to learn from" columns={columns}>
        {draft.rows.map((row, at) => (
          <DataRow key={at}>
            <DataCell>
              <Select label={`How row ${at + 1} turned out`} className="w-badge" options={options} value={String(draft.tags[at] ?? "")} onChange={(value) => dispatch({ type: "tag", row: at, classId: value === "" ? null : Number(value) })} />
            </DataCell>
            {draft.columns.map((column) => (
              <DataCell key={column.name} align={column.kind === "numeric" ? "right" : "left"}>
                <span className="block max-w-menu truncate">{cellText(row[column.name])}</span>
              </DataCell>
            ))}
          </DataRow>
        ))}
      </DataTable>
    </div>
  );
}
