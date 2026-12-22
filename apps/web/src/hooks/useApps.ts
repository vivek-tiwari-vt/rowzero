import { getMessages, listApps, listDeliveries, listPracticeOrders, retryDelivery, switchApp } from "@/lib/api/client";
import { useAction } from "./useAction";
import { useLoad } from "./useLoad";
import { useReloadOn } from "./useRecord";

/** The apps of one business, what was sent to them and the practice order book, asked again when `signal` changes. */
export function useApps(slug: string, signal: string) {
  const apps = useLoad(() => listApps(slug), slug);
  const deliveries = useLoad(() => listDeliveries(slug), slug);
  const book = useLoad(() => listPracticeOrders(slug), slug);
  useReloadOn(signal, apps.reload, 2000);
  useReloadOn(signal, deliveries.reload, 2000);
  useReloadOn(signal, book.reload, 2000);
  return { apps, deliveries, book };
}

/** The exact text each app would get for one order; nothing to ask while there is no such order. */
export const useWouldSend = (decisionId: string | undefined) => useLoad(async () => (decisionId ? getMessages(decisionId) : []), decisionId ?? "");

export const useSwitchApp = (slug: string, reload: () => Promise<void>) =>
  useAction(async (app: string, isOn: boolean) => {
    await switchApp(slug, app, isOn);
    await reload();
  });

export const useRetry = (reload: () => Promise<void>) =>
  useAction(async (id: string) => {
    await retryDelivery(id);
    await reload();
  });

/** The apps alone, for a screen that only says whether anything is connected. */
export const useConnected = (slug: string) => useLoad(() => listApps(slug), slug);
