import { ApiError, getDecision } from "@/lib/api/client";
import { useStream } from "@/state/stream";
import { useLoad } from "./useLoad";

/** One order by its id: a loaded one, else asked from the server. `gone` when this business has no such order. */
export function useOrder(slug: string, id: string | null) {
  const { state, keep } = useStream();
  const order = id ? (state.decisions.find((found) => found.id === id) ?? state.others.find((found) => found.id === id) ?? null) : null;
  const asked = useLoad(async () => {
    if (!id || order) return null;
    try {
      const found = await getDecision(id);
      if (found.workspace_slug !== slug) return { id, error: new ApiError(404, "Not found") };
      keep([found]);
      return null;
    } catch (caught) {
      return { id, error: caught instanceof ApiError ? caught : new ApiError(0, String(caught)) };
    }
  }, `${id}:${state.cleared}`);
  const failed = !order && asked.data?.id === id ? asked.data.error : null;
  // 422: the address does not even hold an id.
  const gone = failed?.status === 404 || failed?.status === 422;
  return { order, gone, error: gone ? null : failed, looking: id !== null && !order && !failed, retry: asked.reload };
}
