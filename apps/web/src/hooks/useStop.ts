import { setStop } from "@/lib/api/client";
import { useAction } from "./useAction";

/** Releases the stop switch of one business. */
export function useStartAgain(after: () => Promise<void>) {
  return useAction(async (slug: string) => {
    await setStop(slug, false);
    await after();
  });
}
