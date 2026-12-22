import { X } from "lucide-react";
import { useRef } from "react";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { DataCell, DataRow, DataTable, type DataColumn } from "@/components/ui/DataTable";
import { Input } from "@/components/ui/Input";
import { MAX_ANCHORS, MAX_CLASSES, classNamesFromFile, type Action, type Draft } from "@/lib/connectDraft";

/** The outcomes it can name: which are trouble, and what each means. */
export function Outcomes({ draft, dispatch }: { draft: Draft; dispatch: (action: Action) => void }) {
  const fixed = classNamesFromFile(draft);
  const heading = useRef<HTMLHeadingElement>(null);
  const columns: DataColumn[] = [
    { key: "name", label: "Outcome" },
    { key: "meaning", label: "What it means" },
    { key: "safe", label: "Needs nothing" },
    ...(fixed ? [] : [{ key: "remove", label: <span className="sr-only">Remove</span> }]),
  ];
  return (
    <div className="flex flex-col gap-2">
      <h3 ref={heading} tabIndex={-1} className="text-base font-semibold text-primary">
        How a row can turn out
      </h3>
      <p className="max-w-prose text-dense text-secondary">Tick the ones that are no trouble. The others are what it looks for.
        {fixed ? ` It learns from up to ${MAX_ANCHORS} rows of your file, some of each outcome.` : ""}
      </p>
      {draft.classes.length ? (
        <DataTable caption="Outcomes" columns={columns}>
          {draft.classes.map((item, at) => (
            <DataRow key={item.id}>
              <DataCell className="text-primary">
                {fixed ? (
                  <span className="block max-w-menu truncate" title={item.name}>
                    {item.name}
                  </span>
                ) : (
                  <Input aria-label={`Name of outcome ${at + 1}`} className="w-badge" value={item.name} onChange={(event) => dispatch({ type: "class", id: item.id, patch: { name: event.target.value } })} />
                )}
              </DataCell>
              <DataCell className="w-full">
                <Input aria-label={`Meaning of outcome ${at + 1}`} value={item.meaning} onChange={(event) => dispatch({ type: "class", id: item.id, patch: { meaning: event.target.value } })} />
              </DataCell>
              <DataCell>
                <Checkbox label={`Outcome ${item.name || at + 1} needs nothing`} checked={item.safe} onChange={(safe) => dispatch({ type: "class", id: item.id, patch: { safe } })} />
              </DataCell>
              {fixed ? null : (
                <DataCell align="right">
                  <Button
                    icon={X}
                    aria-label={`Remove outcome ${at + 1}`}
                    onClick={() => {
                      heading.current?.focus({ preventScroll: true }); // this row is about to go
                      dispatch({ type: "removeClass", id: item.id });
                    }}
                  />
                </DataCell>
              )}
            </DataRow>
          ))}
        </DataTable>
      ) : null}
      {fixed ? null : (
        <div>
          <Button variant="quiet" disabled={draft.classes.length >= MAX_CLASSES} onClick={() => dispatch({ type: "addClass" })}>
            Add an outcome
          </Button>
        </div>
      )}
    </div>
  );
}
