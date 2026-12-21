"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { CheckDraw } from "@/components/ui/CheckDraw";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Kbd } from "@/components/ui/Kbd";
import { Num } from "@/components/ui/Num";
import { ProgressBar } from "@/components/ui/ProgressBar";
import type { ApiError } from "@/lib/api/errors";
import type { Decision, RescueAction } from "@/lib/api/types";
import { atRiskUsd, describeChanges, riskOf } from "@/lib/decision";
import { pct, usd, usdDelta } from "@/lib/format";

interface Props {
  decision: Decision;
  action: RescueAction;
  index: number;
  /** The action was executed: by a person, or automatically. */
  executed: boolean;
  canApprove: boolean;
  pending: boolean;
  failure: ApiError | null;
  onApprove: () => void;
}

function RiskRow({ label, risk, tone }: { label: string; risk: number; tone: "critical" | "neutral" }) {
  return (
    <div className="flex items-center gap-3">
      <span className="w-1/6 shrink-0 text-dense text-muted">{label}</span>
      <ProgressBar value={risk} tone={tone} label={`Risk ${label.toLowerCase()}`} className="flex-1" />
      <Num className="w-8 shrink-0 text-right text-dense text-secondary">{pct(risk)}</Num>
    </div>
  );
}

export function ActionCard({ decision, action, index, executed, canApprove, pending, failure, onApprove }: Props) {
  // Draw the check only when this card saw the approval happen; a decision that was already approved shows it still.
  const [sawPending, setSawPending] = useState(false);
  if (pending && !sawPending) setSawPending(true);
  const changes = describeChanges(action.changes, decision.masked_payload);
  const value = decision.value_at_risk_usd;
  const done = decision.execution_status === "auto_executed" ? "Auto-executed" : "Approved";
  return (
    <li className="flex flex-col gap-3 rounded-lg border bg-elevated p-3">
      <div className="flex flex-col gap-1">
        {changes.map((change) => (
          <p key={change.column} className="font-mono text-base text-primary">
            {change.column} <span className="text-secondary">{change.from} → {change.to}</span>
          </p>
        ))}
      </div>
      <div className="flex flex-col gap-1">
        <RiskRow label="Before" risk={riskOf(decision.p_safe)} tone="critical" />
        <RiskRow label="After" risk={riskOf(action.p_safe_after)} tone="neutral" />
      </div>
      <dl className="flex justify-between gap-3 whitespace-nowrap">
        <div>
          <dt className="text-dense text-muted">Expected loss</dt>
          <dd className="num text-base text-primary">
            {usd(atRiskUsd(value, decision.p_safe))} → {usd(atRiskUsd(value, action.p_safe_after))}
          </dd>
        </div>
        <div>
          <dt className="text-dense text-muted">Action cost</dt>
          <dd className="num text-base text-primary">{usd(action.total_cost_usd, 2)}</dd>
        </div>
        <div>
          <dt className="text-dense text-muted">Net ΔEV</dt>
          <dd className="num text-base font-semibold text-primary">{usdDelta(action.delta_ev_usd)}</dd>
        </div>
      </dl>
      {executed ? (
        <p className="inline-flex items-center gap-2 text-base font-medium text-safe">
          <CheckDraw animated={sawPending} />
          {done}
        </p>
      ) : canApprove ? (
        <div className="flex items-center gap-3">
          {index === 0 ? (
            <>
              <Button variant="primary" pending={pending} onClick={onApprove}>
                Approve and execute
              </Button>
              <Kbd>Enter</Kbd>
            </>
          ) : (
            <Button variant="ghost" pending={pending} onClick={onApprove}>
              Approve
            </Button>
          )}
        </div>
      ) : null}
      {failure ? <ErrorNote error={failure} /> : null}
    </li>
  );
}
