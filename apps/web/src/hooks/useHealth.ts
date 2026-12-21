import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, getHealth } from "@/lib/api/client";
import type { Health } from "@/lib/api/types";

/** Health on mount and whenever the window regains focus. No polling. */
export function useHealth() {
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(true);
  const inflight = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    inflight.current?.abort();
    const controller = new AbortController();
    inflight.current = controller;
    try {
      const next = await getHealth(controller.signal);
      setHealth(next);
      setError(null);
    } catch (caught) {
      if (controller.signal.aborted) return;
      setError(caught instanceof ApiError ? caught : new ApiError(0, String(caught)));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      inflight.current?.abort();
    };
  }, [refresh]);

  return { health, error, loading, refresh };
}
