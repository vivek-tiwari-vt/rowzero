import { getMessages, listApps, listDeliveries, listParts, listPracticeOrders, retryDelivery, switchApp } from "@/lib/api/client";
import { heardApps } from "@/lib/apps/apps";
import { useAction } from "./useAction";
import { useLoad } from "./useLoad";
import { useReloadOn } from "./useRecord";

/** Without the parts the apps are shown as the server says them. */
const loadApps = async (slug: string) => {
  const [apps, parts] = await Promise.all([listApps(slug), listParts().catch(() => [])]);
  return heardApps(apps, parts);
};

/** The apps of one business, what was sent to them and the practice order book, asked again when `signal` changes. */
export function useApps(slug: string, signal: string) {
  const apps = useLoad(() => loadApps(slug), slug);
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
export const useConnected = (slug: string) => useLoad(() => loadApps(slug), slug);
