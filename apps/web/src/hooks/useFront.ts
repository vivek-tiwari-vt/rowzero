import { useMemo } from "react";
import { getHealth, getInsights, getWorkspace, listApps, listArenaRuns, listParts } from "@/lib/api/client";
import type { Insights, WorkspaceDetail } from "@/lib/api/types";
import { proofFigures } from "@/lib/front";
import { INDUSTRY_SLUGS } from "@/lib/site";
import { useLoad } from "./useLoad";
import { orderContext } from "./useOrderContext";

/** One business and its figures, for the public pages, which have no app around them. */
export const useShowcase = (slug: string) => useLoad(async () => ({ detail: await getWorkspace(slug), insights: await getInsights(slug) }), slug);

/** What each part and app says about itself. The health answer is optional: without it the engine is not named. */
export const useBuiltWith = (slug: string) =>
  useLoad(async () => {
    const [apps, health] = await Promise.all([listApps(slug), getHealth().catch(() => null)]);
    return { apps, health };
  }, slug);

export const useStatus = () => useLoad(listParts);

/** The stored test runs of every demo business. A business that does not answer is left out. */
export const useProof = () =>
  useLoad(async () => {
    const all = await Promise.allSettled(INDUSTRY_SLUGS.map(async (slug) => [slug, await listArenaRuns(slug)] as const));
    const answered = all.flatMap((one) => (one.status === "fulfilled" ? [one.value] : []));
    if (!answered.length) throw (all[0] as PromiseRejectedResult).reason;
    return proofFigures(Object.fromEntries(answered));
  });

/** The words for a public page's orders: the same object until the business or its figures change, so nothing redraws. */
export function useShowcaseContext(slug: string, data: { detail: WorkspaceDetail; insights: Insights } | null) {
  return useMemo(() => (data ? orderContext(slug, data.detail, data.insights) : null), [slug, data]);
}
