import { getDecision, listDeliveries } from "@/lib/api/client";
import { isUnsettled } from "@/lib/apps/apps";
import type { Decision } from "@/lib/api/types";
import { useLoad } from "./useLoad";
import { useReloadOn } from "./useRecord";

/**
 * The orders of `ids`, from those already loaded or else asked for, and what was sent to the apps.
 * Asked again when `signal` changes, and while a message may still change when `latest` does: "sent" rings no bell.
 */
export function useStartedAlone(slug: string, ids: readonly string[], loaded: readonly Decision[], signal: string, latest: string) {
  const load = useLoad(
    async () => {
      if (!ids.length) return null;
      const [orders, deliveries] = await Promise.all([
        Promise.all(ids.map((id) => loaded.find((order) => order.id === id) ?? getDecision(id))),
        listDeliveries(slug),
      ]);
      return { orders, deliveries };
    },
    `${slug} ${ids.join()}`,
  );
  const isWaiting = isUnsettled(load.data?.deliveries ?? [], ids);
  useReloadOn(isWaiting ? latest : signal, load.reload, 2000);
  return load;
}
