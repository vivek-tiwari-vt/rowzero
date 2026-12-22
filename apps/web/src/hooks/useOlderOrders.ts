import { useMemo, useRef } from "react";
import { listDecisions } from "@/lib/api/client";
import { withOlder } from "@/lib/orders/older";
import { useStream } from "@/state/stream";
import { useAction } from "./useAction";
import { useLoad } from "./useLoad";

interface Paged {
  key: string;
  ids: ReadonlySet<string>;
  next: string | null;
}

/** The live orders with the older pages behind them; with `waiting`, the pages hold only what waits. */
export function useOlderOrders(slug: string, waiting: boolean) {
  const { state, keep } = useStream();
  // A reset deletes what is stored, so the pages are asked for anew.
  const key = `${slug}:${state.cleared}`;
  const page = async (before: Paged): Promise<Paged> => {
    const found = await listDecisions(slug, waiting, before.next);
    keep(found.decisions);
    return { key: before.key, ids: new Set([...before.ids, ...found.decisions.map((order) => order.id)]), next: found.next };
  };
  // After a lost connection they are read again, as far as they had been, and stay on screen until then.
  const first = useLoad(async () => {
    let now = await page({ key, ids: new Set(), next: null });
    while (now.next && now.ids.size < (paged?.ids.size ?? 0)) now = await page(now);
    return now;
  }, `${key}:${state.reconnects}`);
  const paged: Paged | null = first.data?.key === key ? first.data : null;
  const busy = useRef(false);
  const later = useAction(async () => {
    if (!paged?.next) return;
    const live = new Set(state.decisions.map((order) => order.id));
    let now: Paged = paged;
    // A page of nothing but what is on screen already would look as if nothing happened.
    do now = await page(now);
    while (now.next && [...now.ids].every((id) => paged.ids.has(id) || live.has(id)));
    first.set(now);
  });
  const more = async () => {
    if (busy.current) return;
    busy.current = true;
    await later.run();
    busy.current = false;
  };
  const orders = useMemo(() => withOlder(state.decisions, state.others, paged?.ids ?? new Set()), [state.decisions, state.others, paged]);
  return {
    orders,
    hasMore: paged?.next != null,
    more,
    pending: later.pending,
    loading: first.loading && !paged,
    error: later.error ?? first.error,
    retry: paged && !first.error ? more : first.reload,
  };
}
