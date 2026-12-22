import type { ReactNode } from "react";
import { Shell } from "@/components/shell/Shell";
import { GuideProvider } from "@/state/guide";
import { HealthProvider } from "@/state/health";
import { NotificationsProvider } from "@/state/notifications";
import { StreamProvider } from "@/state/stream";
import { WorkspaceProvider } from "@/state/workspace";

/** The frame of the screens that have no replacement yet. */
export default function OldLayout({ children }: { children: ReactNode }) {
  return (
    <NotificationsProvider>
      <HealthProvider>
        <WorkspaceProvider>
          <StreamProvider>
            <GuideProvider>
              <Shell>{children}</Shell>
            </GuideProvider>
          </StreamProvider>
        </WorkspaceProvider>
      </HealthProvider>
    </NotificationsProvider>
  );
}
