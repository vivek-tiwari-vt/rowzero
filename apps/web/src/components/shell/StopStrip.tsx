"use client";

import { OctagonX } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { useStartAgain } from "@/hooks/useStop";
import { refusal } from "@/lib/roles";
import { useAccount } from "@/state/account";
import { useWorkspace } from "@/state/workspace";

/** On every page while everything is stopped. */
export function StopStrip() {
  const { workspaces, activeSlug, refreshWorkspaces } = useWorkspace();
  const { data: me } = useAccount();
  const startAgain = useStartAgain(refreshWorkspaces);
  const stopped = workspaces.find((workspace) => workspace.slug === activeSlug)?.is_stopped ?? false;
  if (!stopped) return null;
  const why = refusal(me, "change_rules");
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-4 gap-y-1 bg-warn-bg px-4 py-1 text-base text-primary">
      <Icon as={OctagonX} className="text-warn" />
      <p className="min-w-0 flex-1">Everything is stopped: no fix starts by itself.</p>
      {why ? <span className="text-dense text-secondary">{why}</span> : null}
      {startAgain.error ? <span role="alert" className="text-dense text-critical">{startAgain.error.detail}</span> : null}
      <Button variant="quiet" pending={startAgain.pending} disabled={why !== null} onClick={() => void startAgain.run(activeSlug)}>
        Start again
      </Button>
    </div>
  );
}
