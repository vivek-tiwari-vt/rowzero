"use client";

import { CircleHelp } from "lucide-react";
import { Mark } from "./Mark";
import { NavTabs } from "./NavTabs";
import { NotificationBell } from "./NotificationBell";
import { WorkspaceSwitcher } from "./WorkspaceSwitcher";
import { EngineBadge } from "./EngineBadge";
import { TokenFactoryBadge } from "./TokenFactoryBadge";
import { ThemeToggle } from "./ThemeToggle";
import { Button } from "@/components/ui/Button";
import { useHealth } from "@/state/health";

interface Props {
  onShortcuts: () => void;
  notificationsOpen: boolean;
  onNotifications: () => void;
  onNotificationsClose: () => void;
}

export function TopBar({ onShortcuts, notificationsOpen, onNotifications, onNotificationsClose }: Props) {
  const { health, error, loading } = useHealth();
  return (
    <header className="sticky top-0 z-40 flex h-bar shrink-0 items-center gap-4 border-b bg-panel px-4">
      <div className="flex min-w-0 flex-1 basis-0 items-center gap-4">
        <span className="inline-flex shrink-0 items-center gap-2 text-title font-semibold text-primary">
          <Mark />
          RowZero
        </span>
        <WorkspaceSwitcher />
      </div>
      <NavTabs />
      <div className="flex flex-1 basis-0 items-center justify-end gap-2 whitespace-nowrap min-[1180px]:gap-4">
        <EngineBadge health={health} error={error} loading={loading} />
        <TokenFactoryBadge health={health} loading={loading} />
        <div className="flex items-center gap-1">
          <NotificationBell open={notificationsOpen} onToggle={onNotifications} onClose={onNotificationsClose} />
          <ThemeToggle />
          <Button variant="ghost" icon={CircleHelp} aria-label="Keyboard shortcuts" onClick={onShortcuts} />
        </div>
      </div>
    </header>
  );
}
