import { DataCell, DataRow, DataTable, type DataColumn } from "@/components/ui/DataTable";
import { Select } from "@/components/ui/Select";
import { Num } from "@/components/ui/Num";
import { MAX_ANCHORS, MIN_ANCHORS, cellText, tagged, type Action, type Draft } from "@/lib/connectDraft";
import { Group } from "./Group";

function Cells({ draft, row }: { draft: Draft; row: Record<string, unknown> }) {
  return draft.columns.map((column) => (
    <DataCell key={column.name} align={column.kind === "numeric" ? "right" : "left"} className="text-primary">
      <span className="block max-w-menu truncate">{cellText(row[column.name])}</span>
    </DataCell>
  ));
}

/** Image path: the visitor tags the sample rows. Table path: the file already holds the labels, so the rows are only shown. */
export function AnchorTable({ draft, dispatch }: { draft: Draft; dispatch: (action: Action) => void }) {
  const columns: DataColumn[] = draft.columns.map((column) => ({ key: column.name, label: <span className="font-mono">{column.name}</span>, align: column.kind === "numeric" ? "right" : "left" }));
  if (draft.kind === "table") {
    return (
      <Group
        title="Anchors"
        note={
          <>
            The labels come from <span className="font-mono">{draft.target}</span> in the file: up to {MAX_ANCHORS} rows that have a value there, taken class by class. These are the masked
            sample rows the API returned.
          </>
        }
      >
        <DataTable caption="Sample rows" columns={columns}>
          {draft.rows.map((row, at) => (
            <DataRow key={at}>
              <Cells draft={draft} row={row} />
            </DataRow>
          ))}
        </DataTable>
      </Group>
    );
  }
  const options = [
    { value: "", label: "Not tagged" },
    ...draft.classes.filter((item) => item.name.trim() !== "").map((item) => ({ value: String(item.id), label: item.name.trim() })),
  ];
  return (
    <Group
      title="Anchors"
      note={`Tag at least ${MIN_ANCHORS} rows with the class they belong to, at most ${MAX_ANCHORS}. Rows you leave untagged feed the live stream.`}
      aside={
        <p className="text-dense text-muted">
          <Num className="text-secondary">{tagged(draft)}</Num> of {draft.rows.length} tagged
        </p>
      }
    >
      <DataTable caption="Sample rows to tag" columns={[{ key: "tag", label: "Class" }, ...columns]}>
        {draft.rows.map((row, at) => (
          <DataRow key={at}>
            <DataCell>
              <Select
                label={`Class of row ${at + 1}`}
                className="w-badge"
                options={options}
                value={String(draft.tags[at] ?? "")}
                onChange={(value) => dispatch({ type: "tag", row: at, classId: value === "" ? null : Number(value) })}
              />
            </DataCell>
            <Cells draft={draft} row={row} />
          </DataRow>
        ))}
      </DataTable>
    </Group>
  );
}
