"use client";

import { ErrorNote } from "@/components/ui/ErrorNote";
import { Note } from "@/components/ui/Note";
import { Num } from "@/components/ui/Num";
import { Select } from "@/components/ui/Select";
import { Skeleton } from "@/components/ui/Skeleton";
import { useWhatIf } from "@/hooks/useDecisionActions";
import type { Decision, Lever } from "@/lib/api/types";
import { riskOf } from "@/lib/decision";
import { ms, pct, usd, usdDelta } from "@/lib/format";
import { choices, optionValue } from "@/lib/levers";
import { useState } from "react";
import { useWorkspace } from "@/state/workspace";
import { Section } from "./Section";

const current = (decision: Decision, lever: Lever) => String(decision.masked_payload[lever.column] ?? "");

/** One select per lever. A change asks the worker to score that setting for this row; nothing is stored. */
export function WhatIf({ decision, levers }: { decision: Decision; levers: Lever[] }) {
  const { activeSlug } = useWorkspace();
  const query = useWhatIf();
  const [chosen, setChosen] = useState<Record<string, string>>(() =>
    Object.fromEntries(levers.map((lever) => [lever.column, current(decision, lever)])),
  );

  if (levers.length === 0) return null;

  const change = (lever: Lever, text: string) => {
    const next = { ...chosen, [lever.column]: text };
    setChosen(next);
    const overrides = Object.fromEntries(
      levers.filter((l) => next[l.column] !== current(decision, l)).map((l) => [l.column, optionValue(l, next[l.column] ?? "")]),
    );
    if (Object.keys(overrides).length === 0) query.reset();
    else void query.run(activeSlug, { row: decision.masked_payload, overrides });
  };

  const result = query.data;
  return (
    <Section title="What if">
      <div className="grid grid-cols-2 gap-3">
        {levers.map((lever) => (
          <label key={lever.column} className="flex min-w-0 flex-col gap-1">
            <span className="truncate font-mono text-dense text-secondary">{lever.column}</span>
            <Select
              label={lever.column}
              options={choices(lever, decision.masked_payload[lever.column])}
              value={chosen[lever.column] ?? ""}
              disabled={query.pending}
              onChange={(text) => change(lever, text)}
            />
          </label>
        ))}
      </div>
      {query.pending ? <Skeleton className="h-8" /> : null}
      {query.error ? <ErrorNote error={query.error} /> : null}
      {!query.pending && result ? (
        result.override_blocked_by.length > 0 ? (
          <Note tone="warn" title="Blocked by a constraint">
            <ul className="font-mono text-dense">
              {result.override_blocked_by.map((expr) => (
                <li key={expr}>{expr}</li>
              ))}
            </ul>
          </Note>
        ) : result.override ? (
          <div className="flex flex-col gap-2">
            <dl className="grid grid-cols-3 gap-3">
              <div>
                <dt className="text-dense text-muted">Risk after</dt>
                <dd className="num text-base text-primary">{pct(riskOf(result.override.p_safe_after))}</dd>
              </div>
              <div>
                <dt className="text-dense text-muted">Action cost</dt>
                <dd className="num text-base text-primary">{usd(result.override.total_cost_usd, 2)}</dd>
              </div>
              <div>
                <dt className="text-dense text-muted">Net ΔEV</dt>
                <dd className="num text-base font-semibold text-primary">{usdDelta(result.override.delta_ev_usd)}</dd>
              </div>
            </dl>
            <p className="text-dense text-muted">
              Scored in <Num className="text-secondary">{ms(result.telemetry.gpu_inference_ms)}</Num> on the worker,{" "}
              <Num className="text-secondary">{ms(query.elapsedMs ?? 0)}</Num> round trip.
            </p>
          </div>
        ) : null
      ) : null}
    </Section>
  );
}
