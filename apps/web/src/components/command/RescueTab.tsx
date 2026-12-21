"use client";

import { Note } from "@/components/ui/Note";
import type { ApiError } from "@/lib/api/errors";
import type { Decision, WorkspaceDetail } from "@/lib/api/types";
import { actionsOf, canApprove, executedIndex } from "@/lib/decision";
import { usd, usdDelta } from "@/lib/format";
import { ActionCard } from "./ActionCard";
import { PayloadList } from "./PayloadList";
import { Probabilities } from "./Probabilities";
import { Section } from "./Section";
import { StateLabel } from "./StateLabel";
import { TeachForm } from "./TeachForm";
import { WhatIf } from "./WhatIf";

interface Props {
  decision: Decision;
  detail: WorkspaceDetail;
  approve: {
    run: (id: string, index: number) => Promise<unknown>;
    pending: { id: string; index: number } | null;
    failure: { id: string; index: number; error: ApiError } | null;
  };
  teachOpen: boolean;
  onTeach: () => void;
}

export function RescueTab({ decision, detail, approve, teachOpen, onTeach }: Props) {
  const actions = actionsOf(decision);
  const recommended = actions[0];
  const executed = executedIndex(decision);
  const approvable = canApprove(decision.execution_status);
  const classes = Object.keys(detail.policy.class_definitions);

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="min-w-0 truncate font-mono text-title font-medium text-primary">{decision.external_row_id}</h2>
          <StateLabel status={decision.execution_status} />
        </div>
        {recommended ? (
          <div>
            <p className="text-dense text-muted">Net ΔEV of the recommended action</p>
            <p className="num text-hero font-semibold text-primary">{usdDelta(recommended.delta_ev_usd)}</p>
          </div>
        ) : decision.execution_status === "no_viable_action" ? (
          <Note tone="critical" title="No rescue">
            No lever change recovers more than it costs for this row.
          </Note>
        ) : (
          <p className="text-base text-secondary">No action is needed for this row.</p>
        )}
        <p className="flex items-baseline gap-2 text-base">
          <span className="text-dense text-muted">Value at risk</span>
          <span className="num text-primary">{usd(decision.value_at_risk_usd)}</span>
        </p>
      </header>

      {actions.length > 0 ? (
        <Section title="Actions">
          <ul className="flex flex-col gap-3">
            {actions.map((action, index) => (
              <ActionCard
                key={`${decision.id}-${index}`}
                decision={decision}
                action={action}
                index={index}
                executed={executed === index}
                canApprove={approvable}
                pending={approve.pending?.id === decision.id && approve.pending.index === index}
                failure={approve.failure?.id === decision.id && approve.failure.index === index ? approve.failure.error : null}
                onApprove={() => void approve.run(decision.id, index)}
              />
            ))}
          </ul>
        </Section>
      ) : null}

      <WhatIf key={decision.id} decision={decision} levers={detail.controllable_levers} />
      <TeachForm key={`teach-${decision.id}`} decision={decision} classes={classes} open={teachOpen} onToggle={onTeach} />
      <Probabilities decision={decision} />
      <PayloadList decision={decision} profile={detail.schema_profile} />
    </div>
  );
}
