import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { ApiError, runArena } from "@/lib/api/client";
import type { ArenaRequest } from "@/lib/api/types";
import { arenaReducer, initialArenaState } from "@/lib/arena";

/** The API's default; the screen does not offer it as a control. */
const TEST_ROWS = 100;

export type ArenaOptions = Pick<ArenaRequest, "anchor_count" | "include_zero_day">;

/** Runs the benchmark for one workspace and reduces its events. Leaving the page or the workspace aborts the stream. */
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

  const current = state.slug === slug ? state : initialArenaState;
  return { state: current, error: failure?.slug === slug ? failure.error : null, running: current.status === "running", run, stop };
}
