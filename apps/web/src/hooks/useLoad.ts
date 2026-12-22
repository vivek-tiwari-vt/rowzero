import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api/client";

/**
 * Loads once per `key` and again on `reload`. A newer load wins over an older one; the last answer stays while reloading.
 * `set` puts in the answer of a change, so the screen needs no second request.
 */
export function useLoad<T>(load: () => Promise<T>, key: string = "") {
  const [data, set] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(true);
  const latest = useRef(load);
  const sequence = useRef(0);
  useEffect(() => {
    latest.current = load;
  }, [load]);

  const reload = useCallback(async () => {
    const mine = ++sequence.current;
    setLoading(true);
    try {
      const next = await latest.current();
      if (mine !== sequence.current) return;
      set(next);
      setError(null);
    } catch (caught) {
      if (mine === sequence.current) setError(caught instanceof ApiError ? caught : new ApiError(0, String(caught)));
    }
    if (mine === sequence.current) setLoading(false);
  }, []);

  useEffect(() => {
    void reload();
  }, [key, reload]);

  return { data, error, loading, reload, set };
}
