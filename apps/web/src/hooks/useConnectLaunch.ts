import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { createWorkspace } from "@/lib/api/client";
import type { WorkspaceCreateConfig } from "@/lib/api/types";
import { useWorkspace } from "@/state/workspace";
import { useAction } from "./useAction";

/** Creates the workspace, refreshes the list and opens it on Home; resolves null when the API refused. */
export function useConnectLaunch() {
  const router = useRouter();
  const { refreshWorkspaces } = useWorkspace();
  const { run: create, pending, error } = useAction(createWorkspace);
  const [isCreated, setCreated] = useState(false);
  const run = useCallback(
    async (config: WorkspaceCreateConfig, file?: File) => {
      const created = await create(config, file);
      if (!created) return null;
      setCreated(true);
      await refreshWorkspaces();
      router.push(`/app?ws=${encodeURIComponent(created.workspace.slug)}`);
      return created;
    },
    [create, refreshWorkspaces, router],
  );
  // Still busy until the page has changed: the new business is in the list by then and its name reads as taken.
  return { run, pending: pending || isCreated, error };
}
