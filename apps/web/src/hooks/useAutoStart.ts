import { useEffect, useRef } from "react";
import type { StreamState } from "@/lib/api/types";

const LANDING_SPEED_MS = 900;

/**
 * When a workspace's screen opens and its shared stream is not running and has never been started (position 0), starts it once.
 * A paused or finished stream is left alone, and nothing is ever reset automatically.
 */
export function useAutoStart(slug: string, stream: StreamState | undefined, start: (speedMs: number) => unknown) {
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (!stream || handled.current === slug) return;
    handled.current = slug;
    if (!stream.running && stream.position === 0 && stream.total > 0) void start(LANDING_SPEED_MS);
  }, [slug, stream, start]);
}
