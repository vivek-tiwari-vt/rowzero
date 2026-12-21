"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Input } from "@/components/ui/Input";
import { Note } from "@/components/ui/Note";
import { usePolicyUpdate } from "@/hooks/usePolicyActions";
import type { WorkspaceDetail } from "@/lib/api/types";
import { ms, pct } from "@/lib/format";
import { applyCosts, costKey, isDirty } from "@/lib/levers";
import { useToast } from "@/state/toast";
import { useWorkspace } from "@/state/workspace";
import { Section } from "./Section";

/** Each lever column with its allowed options and an editable unit cost; saving goes through the policy route. */
export function LeverList({ detail }: { detail: WorkspaceDetail }) {
  const { activeSlug, refresh } = useWorkspace();
  const toast = useToast();
  const update = usePolicyUpdate(activeSlug);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [invalid, setInvalid] = useState<string[]>([]);
  const levers = detail.controllable_levers;
  if (levers.length === 0) return null;

  const save = async () => {
    const next = applyCosts(levers, edits);
    setInvalid(next.invalid);
    if (next.invalid.length > 0) return;
    const saved = await update.run({ controllable_levers: next.levers });
    if (!saved) return;
    setEdits({});
    await refresh();
    toast.push(`Lever costs saved in ${ms(saved.ms)}`, "safe");
  };

  return (
    <Section title="Levers">
      {levers.map((lever) => (
        <div key={lever.column} className="flex flex-col gap-1">
          <p className="font-mono text-base text-primary">{lever.column}</p>
          <ul className="flex flex-col gap-1">
            {lever.options.map((option) => {
              const key = costKey(lever.column, option.value);
              return (
                <li key={key} className="flex flex-col gap-1">
                  <div className="flex items-center gap-3">
                    <span className="min-w-0 flex-1 truncate font-mono text-dense text-secondary">{String(option.value)}</span>
                    <span className="num shrink-0 text-dense text-muted">{pct(option.friction_rate, 1)} friction</span>
                    <Input
                      aria-label={`Unit cost of ${lever.column} ${option.value}, in dollars`}
                      inputMode="decimal"
                      className="num w-1/4 shrink-0 text-right"
                      value={edits[key] ?? String(option.direct_cost_usd)}
                      onChange={(event) => setEdits({ ...edits, [key]: event.target.value })}
                    />
                  </div>
                  {option.constraint_expr !== "True" ? <p className="truncate font-mono text-micro text-muted">when {option.constraint_expr}</p> : null}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {invalid.length > 0 ? (
        <Note tone="critical" title="Check the costs">
          Enter a dollar amount such as 0.25 for {invalid.join(", ")}.
        </Note>
      ) : null}
      {update.error ? <ErrorNote error={update.error} /> : null}
      {isDirty(levers, edits) ? (
        <div>
          <Button variant="ghost" pending={update.pending} onClick={save}>
            Save costs
          </Button>
        </div>
      ) : null}
    </Section>
  );
}
