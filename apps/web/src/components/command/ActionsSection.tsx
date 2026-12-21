"use client";

import { useState } from "react";
import type { ApiError } from "@/lib/api/errors";
import type { Decision } from "@/lib/api/types";
import { actionsOf, canApprove, executedIndex } from "@/lib/decision";
import { ActionCard, AlternativeRow } from "./ActionCard";
import { Section } from "./Section";

interface Props {
  decision: Decision;
  approve: {
    run: (id: string, index: number) => Promise<unknown>;
    pending: { id: string; index: number } | null;
    failure: { id: string; index: number; error: ApiError } | null;
  };
}

/** The recommended action open, the alternatives as one-line rows. Only one alternative is open at a time. */
export function ActionsSection({ decision, approve }: Props) {
  const [openAlternative, setOpenAlternative] = useState<number | null>(null);
  const actions = actionsOf(decision);
  if (actions.length === 0) return null;
  const executed = executedIndex(decision);
  const approvable = canApprove(decision.execution_status);
  const card = (index: number) => {
    const action = actions[index];
    return action
      ? {
          decision,
          action,
          index,
          executed: executed === index,
          canApprove: approvable,
          pending: approve.pending?.id === decision.id && approve.pending.index === index,
          failure: approve.failure?.id === decision.id && approve.failure.index === index ? approve.failure.error : null,
          onApprove: () => void approve.run(decision.id, index),
        }
      : null;
  };
  const recommended = card(0);
  return (
    <Section title="Actions">
      <ul className="flex flex-col gap-2">
        {recommended ? <ActionCard {...recommended} /> : null}
        {actions.slice(1).map((_, at) => {
          const index = at + 1;
          const props = card(index);
          return props ? <AlternativeRow key={`${decision.id}-${index}`} {...props} open={openAlternative === index} onToggle={() => setOpenAlternative(openAlternative === index ? null : index)} /> : null;
        })}
      </ul>
    </Section>
  );
}
