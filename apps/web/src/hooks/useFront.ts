import { useReducedMotion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { getHealth, getInsights, getWorkspace, listApps, listArenaRuns, listParts, listWorkflowRuns } from "@/lib/api/client";
import type { Decision, Insights, WorkspaceDetail } from "@/lib/api/types";
import { heardApps } from "@/lib/apps/apps";
import { contestOf, lastStation, mayGoWrong, nextHero, proofFigures } from "@/lib/front";
import { HERO_REST, HERO_STEP } from "@/lib/motion";
import { INDUSTRY_SLUGS } from "@/lib/site";
import { useLoad } from "./useLoad";
import { orderContext } from "./useOrderContext";
import { useWhenSeen } from "./useWhenSeen";
import { useLater } from "./useWorkspaceStream";

/** One business and its figures, for the public pages, which have no app around them. */
export const useShowcase = (slug: string) => useLoad(async () => ({ detail: await getWorkspace(slug), insights: await getInsights(slug) }), slug);

/** What each part and app says about itself. The health answer is optional: without it the engine is not named. */
export const useBuiltWith = (slug: string) =>
  useLoad(async () => {
    const [apps, parts, health] = await Promise.all([listApps(slug), listParts().catch(() => []), getHealth().catch(() => null)]);
    return { apps: heardApps(apps, parts), health };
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

/** What may go wrong at each demo business, for the six cards. A business that does not answer has no figure. */
export const useShops = () =>
  useLoad(async () => {
    const all = await Promise.allSettled(INDUSTRY_SLUGS.map(async (slug) => [slug, mayGoWrong(await getInsights(slug))] as const));
    return Object.fromEntries(all.flatMap((one) => (one.status === "fulfilled" ? [one.value] : [])));
  });

/** `contest` is null when the business has had no run that sat an exam. */
export const useContest = (slug: string) => useLoad(async () => ({ contest: contestOf(await listWorkflowRuns(slug)) }), slug);

/**
 * The front page's order, station by station, then the next of `orders`. Pointed at or focused, it goes straight to
 * the order's last station and stays, so the card is never empty at rest; it also stands while paused or out of view.
 * With reduced motion, or before there is an order, it shows the finished one.
 */
export function useHeroWalk(orders: readonly Pick<Decision, "execution_status">[]) {
  const isStill = useReducedMotion();
  const later = useLater();
  const [at, setAt] = useState({ order: 0, station: 0 });
  const [isPaused, setPaused] = useState(false);
  const [isHeld, setHeld] = useState(false);
  const [isSeen, setSeen] = useState(true);
  const ref = useWhenSeen((entry) => setSeen(entry.isIntersecting));
  const count = orders.length;
  const walks = count > 0 && isStill === false;
  const index = walks ? at.order % count : 0;
  const shown = orders[index];
  const last = shown ? lastStation(shown) : 4;
  const runs = walks && !isPaused && !isHeld && isSeen;

  useEffect(() => {
    // Standing still, a timer already set is replaced by one that does nothing.
    later(runs ? (at.station >= last ? HERO_REST : HERO_STEP) : 0, () => {
      if (runs) setAt(nextHero(at, count, last));
    });
  }, [at, runs, count, last, later]);

  return {
    ref,
    walks,
    isPaused,
    order: index,
    station: walks ? Math.min(at.station, last) : last,
    hold: (isOn: boolean) => {
      setHeld(isOn);
      if (isOn) setAt((now) => (now.station === last ? now : { ...now, station: last }));
    },
    toggle: () => {
      setPaused((now) => !now);
      setHeld(false);
    },
  };
}
