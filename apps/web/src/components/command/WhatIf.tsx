"use client";

import { ErrorNote } from "@/components/ui/ErrorNote";
import { Note } from "@/components/ui/Note";
import { Num } from "@/components/ui/Num";
import { Select } from "@/components/ui/Select";
import { Skeleton } from "@/components/ui/Skeleton";
import type { ApiError } from "@/lib/api/errors";
import type { Decision, Lever, WhatIfResponse } from "@/lib/api/types";
import { riskOf } from "@/lib/decision";
import { ms, pct, usd, usdDelta } from "@/lib/format";
import { choices } from "@/lib/levers";
import { Section } from "./Section";

interface Props {
  decision: Decision;
  levers: Lever[];
  chosen: Readonly<Record<string, string>>;
  onChange: (lever: Lever, text: string) => void;
  pending: boolean;
  error: ApiError | null;
  result: WhatIfResponse | null;
  /** Round trip of the last call, measured in the browser. */
  roundTripMs: number | null;
}

/** One select per lever, under the priced grid, for the keyboard. A change asks the worker to score that setting for this row; nothing is stored. */
export function WhatIf({ decision, levers, chosen, onChange, pending, error, result, roundTripMs }: Props) {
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
              disabled={pending}
              onChange={(text) => onChange(lever, text)}
            />
          </label>
        ))}
      </div>
      {pending ? <Skeleton className="h-8" /> : null}
      {error ? <ErrorNote error={error} /> : null}
      {!pending && result ? (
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
              <Num className="text-secondary">{ms(roundTripMs ?? 0)}</Num> round trip.
            </p>
          </div>
        ) : null
      ) : null}
    </Section>
  );
}
