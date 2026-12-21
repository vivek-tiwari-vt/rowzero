import { X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { DataCell, DataRow, DataTable, type DataColumn } from "@/components/ui/DataTable";
import { Input } from "@/components/ui/Input";
import { MAX_CLASSES, MIN_CLASSES, classColours, classNamesFromFile, type Action, type Draft } from "@/lib/connectDraft";
import { ClassDot } from "./ClassDot";
import { Group } from "./Group";

/** The outcome classes of the target column. The API needs two to ten, one of them safe. */
export function ClassEditor({ draft, dispatch }: { draft: Draft; dispatch: (action: Action) => void }) {
  const fixed = classNamesFromFile(draft);
  const colour = classColours(draft);
  const columns: DataColumn[] = [
    { key: "name", label: "Class" },
    { key: "meaning", label: "What it means" },
    { key: "safe", label: "Safe" },
    ...(fixed ? [] : [{ key: "remove", label: <span className="sr-only">Remove</span> }]),
  ];
  return (
    <Group
      title="Classes"
      note={
        fixed
          ? `The values of ${draft.target} in the file. Say what each means and mark the ones that need no rescue as safe.`
          : `The outcomes the target column can take: ${MIN_CLASSES} to ${MAX_CLASSES}. Mark the ones that need no rescue as safe.`
      }
    >
      {draft.classes.length > 0 ? (
        <DataTable caption="Classes of the target column" columns={columns} className="fade-x -mx-4 px-4">
          {draft.classes.map((item, at) => (
            <DataRow key={item.id}>
              <DataCell>
                <span className="flex items-center gap-2">
                  <ClassDot token={colour(item.name)} />
                  {fixed ? (
                    <span className="block max-w-menu truncate font-mono text-dense text-primary">{item.name}</span>
                  ) : (
                    <Input
                      aria-label={`Name of class ${at + 1}`}
                      className="w-badge font-mono text-dense"
                      value={item.name}
                      onChange={(event) => dispatch({ type: "class", id: item.id, patch: { name: event.target.value } })}
                    />
                  )}
                </span>
              </DataCell>
              <DataCell className="w-full">
                <Input
                  aria-label={`Meaning of ${fixed ? item.name : `class ${at + 1}`}`}
                  value={item.meaning}
                  onChange={(event) => dispatch({ type: "class", id: item.id, patch: { meaning: event.target.value } })}
                />
              </DataCell>
              <DataCell>
                <Checkbox label={`${fixed ? item.name : `Class ${at + 1}`} is safe`} checked={item.safe} onChange={(safe) => dispatch({ type: "class", id: item.id, patch: { safe } })} />
              </DataCell>
              {fixed ? null : (
                <DataCell>
                  <Button variant="ghost" icon={X} aria-label={`Remove class ${at + 1}`} onClick={() => dispatch({ type: "removeClass", id: item.id })} />
                </DataCell>
              )}
            </DataRow>
          ))}
        </DataTable>
      ) : null}
      {fixed ? null : (
        <div>
          <Button variant="ghost" disabled={draft.classes.length >= MAX_CLASSES} onClick={() => dispatch({ type: "addClass" })} className="-ml-3">
            Add class
          </Button>
        </div>
      )}
    </Group>
  );
}
