"use client";

import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import { StackedBar } from "@/components/charts/old/StackedBar";
import { Button } from "@/components/ui/Button";
import { DataCell, DataRow, DataTable, type DataColumn } from "@/components/ui/DataTable";
import { Disclosure } from "@/components/ui/Disclosure";
import { Num } from "@/components/ui/Num";
import { Select } from "@/components/ui/Select";
import { Tile } from "@/components/ui/Tile";
import { MAX_ANCHORS, MIN_ANCHORS, cellText, sampleBalance, tagged, type Action, type Draft } from "@/lib/connectDraft";
import { Group } from "./Group";

const SCROLL = "fade-x -mx-4 px-4";

function Cells({ draft, row }: { draft: Draft; row: Record<string, unknown> }) {
  return draft.columns.map((column) => (
    <DataCell key={column.name} align={column.kind === "numeric" ? "right" : "left"} className="text-primary">
      <span className="block max-w-menu truncate">{cellText(row[column.name])}</span>
    </DataCell>
  ));
}

function Balance({ draft }: { draft: Draft }) {
  const [shown, setShown] = useState(false);
  const id = useId();
  const segments = sampleBalance(draft);
  const empty = segments.every((segment) => segment.value === 0);
  const columns: DataColumn[] = draft.columns.map((column) => ({ key: column.name, label: <span className="font-mono">{column.name}</span>, align: column.kind === "numeric" ? "right" : "left" }));
  return (
    <Tile title="Anchors per class" scope={`${draft.rows.length} sample rows`}>
      <p className="max-w-prose text-dense text-secondary">
        The labels come from <span className="font-mono">{draft.target}</span> in the file: up to {MAX_ANCHORS} rows that have a value there, taken class by class.
      </p>
      <div>
        <StackedBar segments={segments} label={`Sample rows per class of ${draft.target}`} empty={empty ? `No sample row has a value in ${draft.target}.` : null} />
      </div>
      <div>
        <Button variant="ghost" aria-expanded={shown} aria-controls={id} icon={ChevronDown} onClick={() => setShown(!shown)} className="-ml-3">
          {shown ? "Hide sample rows" : "Show sample rows"}
        </Button>
      </div>
      <Disclosure open={shown} id={id}>
        <DataTable caption="Sample rows" columns={columns} className={SCROLL}>
          {draft.rows.map((row, at) => (
            <DataRow key={at}>
              <Cells draft={draft} row={row} />
            </DataRow>
          ))}
        </DataTable>
      </Disclosure>
    </Tile>
  );
}

/** Image path: the visitor tags the sample rows. Table path: the file already holds the labels, so the rows are only shown. */
export function AnchorTable({ draft, dispatch }: { draft: Draft; dispatch: (action: Action) => void }) {
  if (draft.kind === "table") return <Balance draft={draft} />;
  const columns: DataColumn[] = draft.columns.map((column) => ({ key: column.name, label: <span className="font-mono">{column.name}</span>, align: column.kind === "numeric" ? "right" : "left" }));
  const options = [
    { value: "", label: "Not tagged" },
    ...draft.classes.filter((item) => item.name.trim() !== "").map((item) => ({ value: String(item.id), label: item.name.trim() })),
  ];
  return (
    <Group title="Anchors" note={`Tag at least ${MIN_ANCHORS} rows with the class they belong to, at most ${MAX_ANCHORS}. Rows you leave untagged feed the live stream.`}>
      <Tile
        title="Sample rows to tag"
        action={
          <span className="text-micro text-muted">
            <Num>{tagged(draft)}</Num> of {draft.rows.length} tagged
          </span>
        }
      >
        <DataTable caption="Sample rows to tag" columns={[{ key: "tag", label: "Class" }, ...columns]} className={SCROLL}>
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
      </Tile>
    </Group>
  );
}
