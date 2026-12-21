import { useEffect, useRef, useState } from "react";
import { ApiError, whatIf } from "@/lib/api/client";
import type { Decision, WhatIfResponse } from "@/lib/api/types";

interface Outcome {
  id: string;
  data: WhatIfResponse | null;
  error: ApiError | null;
}

/**
 * Prices every candidate for a decision: the what-if route with no overrides, whose `sweep` lists them all. It runs when the
 * selected decision changes (not when the same decision is replaced by an approval) and only while `enabled`. An answer for a
 * decision that is no longer selected is dropped.
 */
export function useSweep(slug: string, decision: Decision | null, enabled: boolean) {
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const id = decision?.id ?? null;
  const row = useRef(decision?.masked_payload ?? null);
  useEffect(() => {
    row.current = decision?.masked_payload ?? null;
  }, [decision]);

  useEffect(() => {
    const payload = row.current;
    if (!enabled || id === null || payload === null) return;
    let stale = false;
    whatIf(slug, { row: payload, overrides: {} }).then(
      (data) => {
        if (!stale) setOutcome({ id, data, error: null });
      },
      (caught: unknown) => {
        if (stale) return;
        const error = caught instanceof ApiError ? caught : new ApiError(0, caught instanceof Error ? caught.message : String(caught));
        setOutcome({ id, data: null, error });
      },
    );
    return () => {
      stale = true;
    };
  }, [slug, id, enabled]);

  const current = outcome !== null && outcome.id === id ? outcome : null;
  return { data: current?.data ?? null, error: current?.error ?? null, pending: enabled && id !== null && current === null };
}
