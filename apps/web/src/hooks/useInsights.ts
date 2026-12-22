import { useEffect } from "react";
import { getInsights } from "@/lib/api/client";
import { useLoad } from "./useLoad";
import { useLater } from "./useWorkspaceStream";

/** The figures over every stored order of `slug`. Asked again when `newest` changes, at most every 5 seconds. */
export function useInsights(slug: string, newest?: string) {
  const load = useLoad(async () => ({ slug, figures: await getInsights(slug) }), slug);
  const later = useLater();
  const { reload } = load;
  useEffect(() => {
    if (newest) later(5000, () => void reload(), true);
  }, [newest, later, reload]);
  return { insights: load.data?.slug === slug ? load.data.figures : null, error: load.error, reload };
}
