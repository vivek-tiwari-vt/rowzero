import { getInsights } from "@/lib/api/client";
import { useLoad } from "./useLoad";
import { useReloadOn } from "./useRecord";

/** The figures over every stored order of `slug`. Asked again when `signal` changes, at most every 5 seconds. */
export function useInsights(slug: string, signal = "") {
  const load = useLoad(async () => ({ slug, figures: await getInsights(slug) }), slug);
  const { reload } = load;
  useReloadOn(signal, reload, 5000);
  return { insights: load.data?.slug === slug ? load.data.figures : null, error: load.error, reload };
}
