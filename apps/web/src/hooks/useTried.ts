import { useCallback, useRef, useState } from "react";
import { ApiError, whatIf } from "@/lib/api/client";
import type { WhatIfResponse } from "@/lib/api/types";
import { useLater } from "./useWorkspaceStream";

/** The model reads numbers, names and nothing else that a person can change here. */
export type Changes = Readonly<Record<string, string | number>>;

const NOTHING = { asked: {}, data: null, error: null } as const;

/**
 * One order with some values changed, scored again 250 ms after the last change. Only the newest answer is kept, so an
 * older one that arrives late never overwrites it. Nothing is stored. Key the caller by the order.
 */
export function useTried(slug: string, row: Record<string, unknown>) {
  const [changes, setChanges] = useState<Changes>({});
  /** `asked` is what `data` answers, which lags behind `changes` while a newer question is out. */
  const [result, setResult] = useState<{ asked: Changes; data: WhatIfResponse | null; error: ApiError | null }>(NOTHING);
  const sequence = useRef(0);
  const later = useLater();

  const set = useCallback(
    (column: string, value: string | number) => {
      const next = { ...changes };
      if (value === row[column]) delete next[column];
      else next[column] = value;
      setChanges(next);
      const mine = ++sequence.current;
      later(250, () => {
        if (Object.keys(next).length === 0) return setResult(NOTHING);
        whatIf(slug, { row: { ...row, ...next } as Parameters<typeof whatIf>[1]["row"], overrides: {} }).then(
          (data) => mine === sequence.current && setResult({ asked: next, data, error: null }),
          (caught: unknown) => mine === sequence.current && setResult({ asked: next, data: null, error: caught instanceof ApiError ? caught : new ApiError(0, String(caught)) }),
        );
      });
    },
    [changes, row, slug, later],
  );

  const putBack = useCallback(() => {
    sequence.current += 1;
    later(0, () => undefined);
    setChanges({});
    setResult(NOTHING);
  }, [later]);

  return { changes, set, putBack, asked: result.asked, tried: result.data, error: result.error };
}
