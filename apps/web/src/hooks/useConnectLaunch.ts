import { useCallback, useState } from "react";
import { controlStream, createWorkspace } from "@/lib/api/client";
import type { WorkspaceCreateConfig, WorkspaceCreated } from "@/lib/api/types";
import { useWorkspace } from "@/state/workspace";
import { useAction } from "./useAction";

const SPEED_MS = 900;

/** Creates the workspace, refreshes the list and starts checking its rows; resolves null when the API refused. */
export function useConnectLaunch() {
  const { refreshWorkspaces } = useWorkspace();
  const { run: create, error } = useAction(createWorkspace);
  // Busy over all three calls, or Start can be pressed again while the business is already being made.
  const [pending, setPending] = useState(false);
  const { run: control, error: startError } = useAction(controlStream);
  const [created, setCreated] = useState<WorkspaceCreated | null>(null);
  const run = useCallback(
    async (config: WorkspaceCreateConfig, file?: File) => {
      setPending(true);
      try {
        const made = await create(config, file);
        if (!made) return null;
        // Only Home starts a stream by itself, and the next stop is Orders.
        if (made.stream_rows) await control(made.workspace.slug, { action: "start", speed_ms: SPEED_MS });
        await refreshWorkspaces();
        setCreated(made);
        return made;
      } finally {
        setPending(false);
      }
    },
    [create, control, refreshWorkspaces],
  );
  return { run, pending, created, error, startError };
}
