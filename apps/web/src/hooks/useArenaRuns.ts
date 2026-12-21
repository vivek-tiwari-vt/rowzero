import { useEffect, useState } from "react";
import { listArenaRuns } from "@/lib/api/client";
import type { ArenaRunRecord } from "@/lib/api/types";

/** The workspace's stored runs, newest first. Loads on a workspace change and again whenever `reloadKey` changes. A failed load leaves the screen without past runs. */
export function useArenaRuns(slug: string, reloadKey: unknown): ArenaRunRecord[] {
  const [loaded, setLoaded] = useState<{ slug: string; runs: ArenaRunRecord[] } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    listArenaRuns(slug, controller.signal).then(
      (runs) => setLoaded({ slug, runs }),
      () => undefined,
    );
    return () => controller.abort();
  }, [slug, reloadKey]);

  return loaded?.slug === slug ? loaded.runs : [];
}
