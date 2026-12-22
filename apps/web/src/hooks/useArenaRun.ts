import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { ApiError, runArena } from "@/lib/api/client";
import type { ArenaRequest, ArenaRunRecord } from "@/lib/api/types";
import { arenaReducer, initialArenaState } from "@/lib/arena";
import { useArenaRuns } from "./useArenaRuns";

/** The API's default; the screen does not offer it as a control. */
const TEST_ROWS = 100;

export type ArenaOptions = Pick<ArenaRequest, "anchor_count" | "include_zero_day">;

/** Runs the benchmark for one workspace and reduces its events. Leaving the page or the workspace aborts the stream. A screen with no result of its own shows the newest stored one. */
export function useArenaRun(slug: string) {
  const [state, dispatch] = useReducer(arenaReducer, initialArenaState);
  const [failure, setFailure] = useState<{ slug: string; error: ApiError } | null>(null);
  const controller = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      controller.current?.abort();
      controller.current = null;
    },
    [slug],
  );

  const current = state.slug === slug ? state : initialArenaState;
  const liveDone = current.status === "finished" && current.storedAt === null;
  const { runs, isLoading, loadError, reload } = useArenaRuns(slug, liveDone);
  const newest = runs[0];
  // Before any run here, and after one that was stopped or failed, the newest stored run is on screen.
  const bare = current.status !== "running" && !current.summary;

  useEffect(() => {
    if (bare && newest) dispatch({ type: "show", slug, run: newest });
  }, [bare, newest, slug]);

  const show = useCallback((stored: ArenaRunRecord) => dispatch({ type: "show", slug, run: stored }), [slug]);

  const run = useCallback(
    async (options: ArenaOptions) => {
      controller.current?.abort();
      const mine = new AbortController();
      controller.current = mine;
      setFailure(null);
      dispatch({ type: "start", slug });
      try {
        await runArena(slug, { ...options, test_rows: TEST_ROWS }, (event) => {
          if (controller.current === mine) dispatch({ type: "event", event });
        }, mine.signal);
      } catch (caught) {
        if (controller.current === mine && !mine.signal.aborted) {
          setFailure({ slug, error: caught instanceof ApiError ? caught : new ApiError(0, caught instanceof Error ? caught.message : String(caught)) });
        }
      }
      if (controller.current === mine) dispatch({ type: "end" });
    },
    [slug],
  );

  const stop = useCallback(() => controller.current?.abort(), []);

  return { state: current, error: failure?.slug === slug ? failure.error : null, running: current.status === "running", runs, isLoading, loadError, reload, run, stop, show };
}
