"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Note } from "@/components/ui/Note";
import { Textarea } from "@/components/ui/Textarea";
import { usePolicyUpdate } from "@/hooks/usePolicyActions";
import type { WorkspaceDetail } from "@/lib/api/types";
import { ms } from "@/lib/format";
import { splitColumns } from "@/lib/signals";
import { useToast } from "@/state/toast";
import { useWorkspace } from "@/state/workspace";
import { Section } from "./Section";

/** The rule at rest, with column names in mono; Edit opens a textarea, Deploy policy sends it to the worker. */
export function PolicyEditor({ detail }: { detail: WorkspaceDetail }) {
  const { activeSlug, refresh } = useWorkspace();
  const toast = useToast();
  const update = usePolicyUpdate(activeSlug);
  const [draft, setDraft] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  const rules = detail.policy.natural_language_rules;
  const editing = draft !== null;
  const names = detail.schema_profile.columns.map((column) => column.name);

  const deploy = async () => {
    if (draft === null) return;
    const saved = await update.run({ natural_language_rules: draft.trim() });
    if (!saved) return;
    setSkipped(saved.result.policy_clauses_not_applied);
    setDraft(null);
    await refresh();
    toast.push(`Policy version ${saved.result.policy.version} deployed in ${ms(saved.ms)}`, "safe");
  };

  return (
    <Section
      title="Policy"
      aside={
        editing ? null : (
          <Button variant="ghost" onClick={() => setDraft(rules)} className="-mr-3">
            Edit
          </Button>
        )
      }
    >
      {editing ? (
        <>
          <Textarea aria-label="Policy" rows={7} value={draft} onChange={(event) => setDraft(event.target.value)} />
          <div className="flex items-center gap-2">
            <Button variant="ghost" pending={update.pending} disabled={!draft.trim() || draft.trim() === rules} onClick={deploy}>
              Deploy policy
            </Button>
            <Button variant="ghost" onClick={() => setDraft(null)}>
              Cancel
            </Button>
          </div>
          {update.error ? <ErrorNote error={update.error} /> : null}
        </>
      ) : (
        <p className="text-base text-primary">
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
