import { useCallback, useEffect, useRef, useState } from "react";
import { approveDecision, runForensics, submitFeedback, whatIf } from "@/lib/api/client";
import type { Decision } from "@/lib/api/types";
import { fromApproval } from "@/lib/notifications";
import { useNotifications } from "@/state/notifications";
import { useAction } from "./useAction";

export const useFeedback = () => useAction(submitFeedback);
export const useWhatIf = () => useAction(whatIf);

/** Approves one action of one decision; `pending` and `failure` say which card they belong to. */
export function useApproveRun(onDone: (decision: Decision) => void) {
  const action = useAction(approveDecision);
  const { notify } = useNotifications();
  const [target, setTarget] = useState<{ id: string; index: number } | null>(null);
  const { run: call } = action;
  const run = useCallback(
    async (id: string, index: number) => {
      setTarget({ id, index });
      const decision = await call(id, index);
      if (decision) {
        onDone(decision);
        notify(fromApproval(decision));
      }
      return decision;
    },
    [call, onDone, notify],
  );
  return {
    run,
    pending: action.pending ? target : null,
    failure: action.error && target ? { ...target, error: action.error } : null,
  };
}

/**
 * Runs forensics for one decision and stores the brief on it. The call takes seconds, so the decision is
 * read again afterwards: an approval made meanwhile must not be overwritten.
 */
export function useForensicsRun(decisions: readonly Decision[], onDone: (decision: Decision) => void) {
  const action = useAction(runForensics);
  const [target, setTarget] = useState<string | null>(null);
  const latest = useRef(decisions);
  useEffect(() => {
    latest.current = decisions;
  }, [decisions]);
  const { run: call } = action;
  const run = useCallback(
    async (id: string) => {
      setTarget(id);
      const brief = await call(id);
      const current = latest.current.find((d) => d.id === id);
      if (brief && current) onDone({ ...current, forensic_report: { ...brief } });
      return brief;
    },
    [call, onDone],
  );
  return {
    run,
    pendingId: action.pending ? target : null,
    failure: action.error && target ? { id: target, error: action.error } : null,
  };
}
