import { useCallback, useEffect, useMemo, useState } from "react";
import type { Decision } from "@/lib/api/types";
import { useNotifications } from "@/state/notifications";

/**
 * The selected decision, kept by id so it stays put while new rows arrive on top. When nothing is selected
 * (first load, or the selected row vanished after a reset) the first row `preferred` accepts is chosen.
 * `onRequested` hears the id when a notification's action selected it, so a screen can open its inspector.
 */
export function useRowSelection(decisions: readonly Decision[], preferred: (decision: Decision) => boolean, onRequested?: (id: string) => void) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { rowRequest, consumeRowRequest } = useNotifications();
  const selected = useMemo(() => decisions.find((d) => d.id === selectedId) ?? null, [decisions, selectedId]);

  // A notification's "Show first row": waits until the decision is in the list, then selects it once.
  useEffect(() => {
    if (!rowRequest || !decisions.some((d) => d.id === rowRequest.rowId)) return;
    setSelectedId(rowRequest.rowId);
    consumeRowRequest();
    onRequested?.(rowRequest.rowId);
  }, [rowRequest, decisions, consumeRowRequest, onRequested]);

  useEffect(() => {
    if (selected) return;
    const first = decisions.find(preferred);
    if (first) setSelectedId(first.id);
  }, [selected, decisions, preferred]);

  /** Selects the row `step` places from the current one (the first row when none is selected); returns its index. */
  const move = useCallback(
    (step: number): number | null => {
      if (decisions.length === 0) return null;
      const at = selected ? decisions.indexOf(selected) : -1;
      const next = Math.min(decisions.length - 1, Math.max(0, at + step));
      const target = decisions[next];
      if (!target) return null;
      setSelectedId(target.id);
      return next;
    },
    [decisions, selected],
  );

  return { selected, select: setSelectedId, move };
}
