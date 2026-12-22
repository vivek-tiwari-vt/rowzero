import type { ArenaRunRecord } from "@/lib/api/types";
import { listArenaRuns } from "@/lib/api/client";
import { useLoad } from "./useLoad";

const NONE: ArenaRunRecord[] = [];

/** The workspace's stored runs, newest first. Loads on a workspace change and again whenever `reloadKey` changes. */
export function useArenaRuns(slug: string, reloadKey: unknown) {
  const load = useLoad(async () => ({ slug, runs: await listArenaRuns(slug) }), `${slug} ${String(reloadKey)}`);
  const runs = load.data?.slug === slug ? load.data.runs : null;
  return { runs: runs ?? NONE, isLoading: !runs && !load.error, loadError: runs ? null : load.error, reload: load.reload };
}
