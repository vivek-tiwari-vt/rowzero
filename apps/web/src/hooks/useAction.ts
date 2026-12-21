import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api/client";

export interface ActionState<R> {
  pending: boolean;
  error: ApiError | null;
  /** Wall time of the last finished call, measured with performance.now(). */
  elapsedMs: number | null;
  data: R | null;
}

/** Runs one API call at a time-of-click. `run` resolves with the result, or null when the call failed (see `error`). */
export function useAction<A extends unknown[], R>(fn: (...args: A) => Promise<R>) {
  const [state, setState] = useState<ActionState<R>>({ pending: false, error: null, elapsedMs: null, data: null });
  const latest = useRef(fn);
  useEffect(() => {
    latest.current = fn;
  }, [fn]);

  const run = useCallback(async (...args: A): Promise<R | null> => {
    const started = performance.now();
    setState((prev) => ({ ...prev, pending: true, error: null }));
    try {
      const data = await latest.current(...args);
      setState({ pending: false, error: null, elapsedMs: performance.now() - started, data });
      return data;
    } catch (caught) {
      const error = caught instanceof ApiError ? caught : new ApiError(0, caught instanceof Error ? caught.message : String(caught));
      setState((prev) => ({ ...prev, pending: false, error, elapsedMs: performance.now() - started }));
      return null;
    }
  }, []);

  const reset = useCallback(() => setState({ pending: false, error: null, elapsedMs: null, data: null }), []);

  return { ...state, run, reset };
}
