import { listActivity } from "@/lib/api/client";
import { MOMENT_KINDS } from "@/lib/chartMoments";
import { useLoad } from "./useLoad";

/** What happened in this business that a time chart pins. Without an answer there are no pins, and no error. */
export function useMoments(slug: string) {
  const load = useLoad(async () => ({ slug, page: await listActivity(slug, MOMENT_KINDS) }), slug);
  return load.data?.slug === slug ? load.data.page : null;
}
