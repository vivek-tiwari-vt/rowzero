"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Note } from "@/components/ui/Note";
import { Textarea } from "@/components/ui/Textarea";
import { usePolicyUpdate } from "@/hooks/usePolicyActions";
import type { WorkspaceDetail } from "@/lib/api/types";
import { fromPolicy } from "@/lib/notifications";
import { splitColumns } from "@/lib/signals";
import { useNotifications } from "@/state/notifications";
import { useWorkspace } from "@/state/workspace";
import { Section } from "./Section";

/** The rule in at most four lines, column names in mono. Edit opens a textarea in place; Deploy policy sends the change to the worker. */
export function PolicyEditor({ detail }: { detail: WorkspaceDetail }) {
  const { activeSlug, refresh } = useWorkspace();
  const { notify } = useNotifications();
  const update = usePolicyUpdate(activeSlug);
  const [draft, setDraft] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  const rules = detail.policy.natural_language_rules;
  const editing = draft !== null;
  const names = detail.schema_profile.columns.map((column) => column.name);
  const changed = draft !== null && draft.trim() !== "" && draft.trim() !== rules;

  const deploy = async () => {
    if (draft === null) return;
    const saved = await update.run({ natural_language_rules: draft.trim() });
    if (!saved) return;
    setSkipped(saved.result.policy_clauses_not_applied);
    setDraft(null);
    await refresh();
    notify(fromPolicy(saved.result.policy.version, saved.ms));
  };

  return (
    <Section title="Policy">
      {editing ? (
        <Textarea aria-label="Policy" rows={7} value={draft} onChange={(event) => setDraft(event.target.value)} />
      ) : (
        <p className="line-clamp-4 text-base text-primary" title={rules}>
          {splitColumns(rules, names).map((segment, at) =>
            segment.column ? (
              <span key={at} className="font-mono text-dense">
                {segment.text}
              </span>
            ) : (
              <span key={at}>{segment.text}</span>
            ),
          )}
        </p>
      )}
      <div className="flex items-center gap-2">
        <Button variant="ghost" onClick={() => setDraft(editing ? null : rules)} className="-ml-3">
          {editing ? "Cancel" : "Edit"}
        </Button>
        <Button variant="ghost" pending={update.pending} disabled={!changed} onClick={deploy}>
          Deploy policy
        </Button>
      </div>
      {update.error ? <ErrorNote error={update.error} /> : null}
      {skipped.length > 0 && !editing ? (
        <Note tone="warn" title="Clauses not applied">
          <ul className="flex flex-col gap-1">
            {skipped.map((clause) => (
              <li key={clause}>{clause}</li>
            ))}
          </ul>
        </Note>
      ) : null}
    </Section>
  );
}
