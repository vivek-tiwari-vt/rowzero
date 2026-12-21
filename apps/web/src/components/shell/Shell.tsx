"use client";

import { useState, type ReactNode } from "react";
import { useShortcuts } from "@/hooks/useShortcuts";
import { useNotifications } from "@/state/notifications";
import { useStream } from "@/state/stream";
import { useWorkspace } from "@/state/workspace";
import { GuideCard } from "@/components/guide/GuideCard";
import { ApiUnreachable } from "./ApiUnreachable";
import { ContextRibbon } from "./ContextRibbon";
import { ShortcutsModal } from "./ShortcutsModal";
import { ToastStack } from "./ToastStack";
import { TopBar } from "./TopBar";

/** The app frame: top bar, optional ribbon, and the screen in `main`, which fills the rest of the viewport. */
export function Shell({ children }: { children: ReactNode }) {
  const [shortcuts, setShortcuts] = useState(false);
  const [panel, setPanel] = useState(false);
  const { markRead } = useNotifications();
  const { detail, status, error, refresh, refreshWorkspaces } = useWorkspace();
  const { state } = useStream();
  // Only before the first workspace load: a later failed refresh must not unmount the screen and lose its state.
  const unreachable = detail === null && ((status === "error" && error?.status === 0) || (status === "loading" && state.connection === "reconnecting"));

  const openPanel = () => {
    setPanel(true);
    markRead("all");
  };
  useShortcuts({ "?": () => setShortcuts(true), n: openPanel });

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <TopBar
        onShortcuts={() => setShortcuts(true)}
        notificationsOpen={panel}
        onNotifications={() => (panel ? setPanel(false) : openPanel())}
        onNotificationsClose={() => setPanel(false)}
      />
      <ContextRibbon />
      <main className="min-h-0 flex-1 overflow-auto">
        {unreachable ? (
          <ApiUnreachable
            onRetry={() => {
              void refresh();
              void refreshWorkspaces();
            }}
          />
        ) : (
          children
        )}
      </main>
      <GuideCard />
      <ShortcutsModal open={shortcuts} onClose={() => setShortcuts(false)} />
      <ToastStack />
    </div>
  );
}
