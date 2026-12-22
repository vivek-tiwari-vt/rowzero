import { useEffect, useRef, useState } from "react";
import { getDecisionRun, getObservability, getRun, listActivity } from "@/lib/api/client";
import { kindsOf, WRONG_KINDS, type KindGroup } from "@/lib/record/kinds";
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

/** The record's lines for one business and kind, newest first, with new ones pushed in on top. */
export function useActivity(workspace: string | null, group: KindGroup | "all", signal: string) {
  const key = `${workspace ?? ""}|${group}`;
  const load = useLoad(async () => ({ key, page: await listActivity(workspace, kindsOf(group)) }), key);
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
    const page = await listActivity(workspace, kindsOf(group), mine.next);
    setHeld((now) => (now?.key === key ? { key, ...olderPage(now, page) } : now));
  });
  return { held: shown, isStale: shown !== mine, error: load.error, reload: load.reload, older };
}

/** Figures over the last `hours`. It reads every stored step, so it is asked again twice a minute at most. */
export function useObservability(hours: number, workspace: string | null, signal: string) {
  const key = `${hours}|${workspace ?? ""}`;
  const load = useLoad(async () => ({ key, figures: await getObservability(hours, workspace) }), key);
  useReloadOn(signal, load.reload, 30_000);
  return { figures: load.data?.key === key ? load.data.figures : null, error: load.error, reload: load.reload };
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
