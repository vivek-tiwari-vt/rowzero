"use client";

import { ChevronDown, ChevronUp } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { CheckDraw } from "@/components/ui/CheckDraw";
import { Disclosure } from "@/components/ui/Disclosure";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Icon } from "@/components/ui/Icon";
import { Kbd } from "@/components/ui/Kbd";
import { Num } from "@/components/ui/Num";
import type { ApiError } from "@/lib/api/errors";
import type { Decision, RescueAction } from "@/lib/api/types";
import { atRiskUsd, describeChanges } from "@/lib/decision";
import { usd, usdDelta } from "@/lib/format";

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

/** The changes, expected loss before and after, cost, Net ΔEV, and the approve control. */
function ActionBody({ decision, action, index, executed, canApprove, pending, failure, onApprove }: Props) {
  // Draw the check only when this card saw the approval happen; a decision that was already approved shows it still.
  const [sawPending, setSawPending] = useState(false);
  if (pending && !sawPending) setSawPending(true);
  const changes = describeChanges(action.changes, decision.masked_payload);
  const value = decision.value_at_risk_usd;
  const done = decision.execution_status === "auto_executed" ? "Auto-executed" : "Approved";
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        {changes.map((change) => (
          <p key={change.column} className="font-mono text-base text-primary">
            {change.column} <span className="text-secondary">{change.from} → {change.to}</span>
          </p>
        ))}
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
            <Button variant="ghost" pending={pending} onClick={onApprove} className="-ml-3">
              Approve
            </Button>
          )}
        </div>
      ) : null}
      {failure ? <ErrorNote error={failure} /> : null}
    </div>
  );
}

/** The recommended action, open. */
export function ActionCard(props: Props) {
  return (
    <li className="rounded-lg border bg-elevated p-3">
      <ActionBody {...props} />
    </li>
  );
}

/** An alternative as one line: its change and Net ΔEV. It opens in place; the caller keeps one open at a time. */
export function AlternativeRow({ open, onToggle, ...props }: Props & { open: boolean; onToggle: () => void }) {
  const changes = describeChanges(props.action.changes, props.decision.masked_payload);
  const first = changes[0];
  const text = first ? `${first.column} ${first.from} → ${first.to}${changes.length > 1 ? ` +${changes.length - 1}` : ""}` : "";
  const id = `alternative-${props.index}`;
  return (
    <li className="border-b">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={onToggle}
        className="press hit flex h-row w-full items-center gap-2 rounded-md text-left hover:bg-subtle"
      >
        <span className="min-w-0 flex-1 truncate font-mono text-dense text-secondary">{text}</span>
        <Num className="shrink-0 text-dense font-semibold text-primary">{usdDelta(props.action.delta_ev_usd)}</Num>
        <Icon as={open ? ChevronUp : ChevronDown} className="text-muted" />
      </button>
      <Disclosure open={open} id={id}>
        <div className="pb-3 pt-1">
          <ActionBody {...props} />
        </div>
      </Disclosure>
    </li>
  );
}
