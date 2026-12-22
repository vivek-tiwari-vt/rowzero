import { useEffect, useRef, useState } from "react";
import { getFixPlan, getModels, getWorkshopData, listDecisions, predictRow, putModelLive } from "@/lib/api/client";
import type { FixPlan, GoLive, Prediction } from "@/lib/api/types";
import { useAction } from "./useAction";
import { useLoad } from "./useLoad";
import { useReloadOn } from "./useRecord";
import { useLater } from "./useWorkspaceStream";

/** The job boards of `slug`. Asked again when `signal` changes: a run moved on. */
export function useModels(slug: string, signal: string) {
  const load = useLoad(async () => ({ slug, models: await getModels(slug) }), slug);
  const { reload, set } = load;
  useReloadOn(signal, reload, 1000);
  const goLive = useAction(async (body: GoLive) => {
    set({ slug, models: await putModelLive(slug, body) });
    return body;
  });
  return { models: load.data?.slug === slug ? load.data.models : null, error: load.error, reload, goLive };
}

export function useWorkshopData(slug: string, signal: string) {
  const load = useLoad(async () => ({ slug, data: await getWorkshopData(slug) }), slug);
  useReloadOn(signal, load.reload, 1000);
  return { data: load.data?.slug === slug ? load.data.data : null, error: load.error, reload: load.reload };
}

/** The newest order, to fill "Try it" with real values. `order` is null when there is none. */
export function useNewestOrder(slug: string) {
  const load = useLoad(async () => ({ slug, order: (await listDecisions(slug, false, null)).decisions[0] ?? null }), slug);
  return { loaded: load.data?.slug === slug ? load.data : null, error: load.error, reload: load.reload };
}

/** Asks 400 ms after `key` last changed. Only the answer to the newest question is kept; `key` null asks nothing. */
function useAsked<T>(key: string, ask: (key: string) => Promise<T>) {
  const call = useAction(ask);
  const later = useLater();
  const newest = useRef(key);
  const [held, setHeld] = useState<{ asked: string; answer: T } | null>(null);
  const { run } = call;
  useEffect(() => {
    newest.current = key;
    later(400, () => void run(key).then((answer) => answer !== null && newest.current === key && setHeld({ asked: key, answer })));
  }, [key, later, run]);
  return { answer: held?.answer ?? null, isStale: held?.asked !== key, error: call.error };
}

export function usePrediction(modelId: string, row: Record<string, unknown>) {
  return useAsked<Prediction>(JSON.stringify([modelId, row]), (key) => {
    const [id, asked] = JSON.parse(key) as [string, Record<string, unknown>];
    return predictRow(id, asked);
  });
}

/** `signal` changes when the waiting list does. */
export function useFixPlan(slug: string, budget: number, signal: string) {
  const [tries, setTries] = useState(0);
  const asked = useAsked<FixPlan>(JSON.stringify([slug, budget, signal, tries]), (key) => {
    const [business, usd] = JSON.parse(key) as [string, number];
    return getFixPlan(business, usd);
  });
  return { ...asked, retry: () => setTries(tries + 1) };
}
