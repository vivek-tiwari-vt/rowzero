import { useCallback, useState } from "react";
import { toggleAnchor, updatePolicy } from "@/lib/api/client";
import type { PolicyUpdate } from "@/lib/api/types";
import { useAction } from "./useAction";

/** Saves part of the policy and reports how long the worker round trip took, measured here. */
export function usePolicyUpdate(slug: string) {
  const action = useAction(updatePolicy);
  const { run: call } = action;
  const run = useCallback(
    async (body: PolicyUpdate) => {
      const started = performance.now();
      const result = await call(slug, body);
      return result ? { result, ms: performance.now() - started } : null;
    },
    [call, slug],
  );
  return { run, pending: action.pending, error: action.error };
}

/** Switches one anchor; a refusal (409) is kept with the anchor it belongs to. */
export function useAnchorToggle(slug: string, onDone: () => void) {
  const action = useAction(toggleAnchor);
  const [target, setTarget] = useState<string | null>(null);
  const { run: call } = action;
  const run = useCallback(
    async (id: string, enabled: boolean) => {
      setTarget(id);
      const result = await call(slug, id, enabled);
      if (result) onDone();
      return result;
    },
    [call, slug, onDone],
  );
  return {
    run,
    busyId: action.pending ? target : null,
    failure: action.error && target ? { id: target, error: action.error } : null,
  };
}
