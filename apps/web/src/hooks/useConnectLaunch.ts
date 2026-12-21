import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { createWorkspace } from "@/lib/api/client";
import type { WorkspaceCreateConfig } from "@/lib/api/types";
import { useWorkspace } from "@/state/workspace";
import { useAction } from "./useAction";

/** Creates the workspace, refreshes the list and opens it on the Command center; resolves null when the API refused. */
export function useConnectLaunch() {
  const router = useRouter();
  const { refreshWorkspaces } = useWorkspace();
  const { run: create, pending, error } = useAction(createWorkspace);
  const run = useCallback(
    async (config: WorkspaceCreateConfig, file?: File) => {
      const created = await create(config, file);
      if (!created) return null;
      await refreshWorkspaces();
      router.push(`/?ws=${encodeURIComponent(created.workspace.slug)}`);
      return created;
    },
    [create, refreshWorkspaces, router],
  );
  return { run, pending, error };
}
