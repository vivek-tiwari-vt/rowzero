import { useCallback, useRef } from "react";
import { initialTrack, streamNotices } from "@/lib/notifications";
import type { StreamSignal } from "@/lib/stream";
import { useNotifications } from "@/state/notifications";

/** Turns what happens on the stream into notifications. Returns the listener `useWorkspaceStream` calls. */
export function useStreamNotices() {
  const { notify } = useNotifications();
  const track = useRef(initialTrack);
  return useCallback(
    (signal: StreamSignal) => {
      const result = streamNotices(track.current, signal);
      track.current = result.track;
      for (const draft of result.drafts) notify(draft);
    },
    [notify],
  );
}
