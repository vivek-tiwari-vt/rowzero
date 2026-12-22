"use client";

import type { ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { useAccount } from "@/state/account";
import { FeedProvider } from "@/state/feed";
import { HealthProvider } from "@/state/health";
import { NotificationsProvider } from "@/state/notifications";
import { StreamProvider } from "@/state/stream";
import { WorkspaceProvider } from "@/state/workspace";
import { FrameSkeleton } from "./FrameSkeleton";

/** Everything the app's pages read. Keyed by who is asking: signing in, out or switching loads it all afresh. */
export function AppProviders({ children }: { children: ReactNode }) {
  const { data: me, loading, error, reload } = useAccount();
  if (loading && !me) return <FrameSkeleton />;
  // Not knowing who is asking is not the same as being a guest.
  if (!me && error) {
    return (
      <div className="mx-auto flex min-h-dvh max-w-form flex-col items-start justify-center gap-3 p-4">
        <ErrorNote error={error} />
        <Button variant="primary" onClick={() => void reload()}>
          Try again
        </Button>
      </div>
    );
  }
  return (
    <NotificationsProvider key={`${me?.user?.id ?? "guest"}:${me?.team?.id ?? ""}`}>
      <HealthProvider>
        <WorkspaceProvider>
          <StreamProvider>
            <FeedProvider>{children}</FeedProvider>
          </StreamProvider>
        </WorkspaceProvider>
      </HealthProvider>
    </NotificationsProvider>
  );
}
