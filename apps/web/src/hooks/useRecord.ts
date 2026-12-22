import { useEffect, useRef, useState } from "react";
import { getDecisionRun, getObservability, getRun, listActivity } from "@/lib/api/client";
import type { Observability } from "@/lib/api/types";
import { kindsOf, WRONG_KINDS, type KindGroup } from "@/lib/record/kinds";
import { fitStretch, isNamedByStep, needle, runName } from "@/lib/record/shape";
import { firstPage, mergePage, olderPage, type Held } from "@/lib/record/pages";
import { useAction } from "./useAction";
import { useLoad } from "./useLoad";
import { useLater } from "./useWorkspaceStream";

/** Asks again when `signal` changes, at most once every `ms`, however busy the stream is. */
export function useReloadOn(signal: string, reload: () => Promise<void>, ms: number) {
  const later = useLater();
  // What is there at mount is already being loaded.
  const seen = useRef(signal);
  useEffect(() => {
    if (!signal || signal === seen.current) return;
    seen.current = signal;
    later(ms, () => void reload(), true);
  }, [signal, ms, later, reload]);
}

/** What the server is asked to find, once typing has stopped for a moment. */
export function useSought(typed: string, isNumbered: boolean) {
  const next = needle(typed, isNumbered);
  const [sought, setSought] = useState("");
  const later = useLater();
  useEffect(() => later(300, () => setSought(next)), [next, later]);
  return sought;
}

/** The record's lines for one business, kind and search, newest first, with new ones pushed in on top. */
export function useActivity(workspace: string | null, group: KindGroup | "all", q: string, signal: string) {
  const key = `${workspace ?? ""}|${group}|${q}`;
  const load = useLoad(async () => ({ key, page: await listActivity(workspace, kindsOf(group), undefined, undefined, q) }), key);
  useReloadOn(signal, load.reload, 3000);
  const [held, setHeld] = useState<(Held & { key: string }) | null>(null);
  const [seen, setSeen] = useState(load.data);
  if (load.data !== seen) {
    setSeen(load.data);
    if (load.data) {
      const { key: loaded, page } = load.data;
      setHeld((now) => ({ key: loaded, ...(now?.key === loaded ? mergePage(now, page) : firstPage(page)) }));
    }
  }
  const mine = held?.key === key ? held : null;
  // Until the new choice has answered, the old lines stay (dimmed) so the page does not jump.
  const shown = mine ?? (load.error ? null : held);
  const older = useAction(async () => {
    if (!mine?.next) return;
    const page = await listActivity(workspace, kindsOf(group), mine.next, undefined, q);
    setHeld((now) => (now?.key === key ? { key, ...olderPage(now, page) } : now));
  });
  return { held: shown, isStale: shown !== mine, error: load.error, reload: load.reload, older };
}

/**
 * Figures over the last `chosen` hours. With no choice it is the shortest stretch that holds everything, settled once
 * so it does not change under a reader. It reads every stored step, so it is asked again twice a minute at most.
 */
export function useObservability(chosen: number | null, workspace: string | null, signal: string) {
  const key = `${chosen ?? ""}|${workspace ?? ""}`;
  const [fitted, setFitted] = useState<{ key: string; hours: number } | null>(null);
  const settled = chosen ?? (fitted?.key === key ? fitted.hours : null);
  const load = useLoad(async () => {
    let hours = settled ?? 24;
    let figures = await getObservability(hours, workspace);
    if (settled === null) {
      hours = fitStretch(figures);
      if (hours !== 24) figures = await getObservability(hours, workspace);
    }
    return { key, hours, figures };
  }, key);
  // Taken from the answer that won, so a late one for another choice settles nothing.
  if (load.data?.key === key && fitted?.key !== key) setFitted({ key, hours: load.data.hours });
  useReloadOn(signal, load.reload, 30_000);
  return { figures: load.data?.key === key ? load.data.figures : null, hours: settled, error: load.error, reload: load.reload };
}

/**
 * The runs with what long jobs and requests among them were: the list does not carry it, so each of those is read,
 * once. Until all of a newer list are named, the older one stays, so no run is missing from it meanwhile.
 */
export function useNamedRuns(runs: Observability["slowest"] | undefined) {
  const known = useRef(new Map<string, string>());
  const ids = (runs ?? []).filter(isNamedByStep).map((run) => run.trace_id);
  const load = useLoad(async () => {
    const found = await Promise.all(
      ids.map(async (id) => {
        let name = known.current.get(id);
        if (name === undefined) {
          const run = await getRun(id).catch(() => null);
          name = runName(run?.spans.find((span) => !span.parent_id)?.attributes) ?? "";
          // A run that could not be read is asked for again with the next list.
          if (run) known.current.set(id, name);
        }
        return [id, name] as const;
      }),
    );
    return Object.fromEntries(found);
  }, ids.join(" "));
  const [held, setHeld] = useState<{ runs: Observability["slowest"]; names: Record<string, string> } | null>(null);
  if (!runs) {
    if (held) setHeld(null);
  } else if (held?.runs !== runs && ids.every((id) => load.data && id in load.data)) {
    setHeld({ runs, names: load.data ?? {} });
  }
  return held;
}

export const useWrong = (workspace: string | null, signal: string) => {
  const key = workspace ?? "";
  const load = useLoad(async () => ({ key, page: await listActivity(workspace, WRONG_KINDS) }), key);
  useReloadOn(signal, load.reload, 10_000);
  return { data: load.data?.key === key ? load.data.page : null, error: load.error, reload: load.reload };
};

/** Which run to show: the one that checked an order, or one by its own id. */
export interface RunRef {
  decisionId?: string | null;
  traceId?: string | null;
}

export const useRunOf = ({ decisionId, traceId }: RunRef) =>
  useLoad(() => (traceId ? getRun(traceId) : getDecisionRun(decisionId ?? "")), traceId ?? decisionId ?? "");
