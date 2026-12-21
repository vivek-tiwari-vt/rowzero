"use client";

import { CircleHelp, Compass } from "lucide-react";
import { Mark } from "./Mark";
import { NavTabs } from "./NavTabs";
import { NotificationBell } from "./NotificationBell";
import { WorkspaceSwitcher } from "./WorkspaceSwitcher";
import { EngineBadge } from "./EngineBadge";
import { TokenFactoryBadge } from "./TokenFactoryBadge";
import { ThemeToggle } from "./ThemeToggle";
import { Button } from "@/components/ui/Button";
import { useGuide } from "@/state/guide";
import { useHealth } from "@/state/health";

interface Props {
  onShortcuts: () => void;
  notificationsOpen: boolean;
  onNotifications: () => void;
  onNotificationsClose: () => void;
}

/** One row from 768 px; below that two rows, the second holding the tabs. */
export function TopBar({ onShortcuts, notificationsOpen, onNotifications, onNotificationsClose }: Props) {
  const { health, error, loading } = useHealth();
  const guide = useGuide();
  return (
    <header className="sticky top-0 z-40 flex shrink-0 flex-wrap items-center gap-x-2 border-b bg-panel px-4 md:h-bar md:flex-nowrap md:gap-4">
      <div className="flex h-bar min-w-0 flex-1 basis-0 items-center gap-2 md:h-auto md:gap-4">
        <span className="inline-flex shrink-0 items-center gap-2 text-title font-semibold text-primary">
          <Mark />
          RowZero
        </span>
        <WorkspaceSwitcher />
      </div>
      <NavTabs />
      <div className="flex h-bar shrink-0 items-center justify-end gap-2 whitespace-nowrap md:h-auto md:flex-1 md:shrink md:basis-0 min-[1180px]:gap-4">
        <div className="hidden md:contents">
          <EngineBadge health={health} error={error} loading={loading} />
          <TokenFactoryBadge health={health} loading={loading} />
        </div>
        <div className="flex items-center gap-1">
          <NotificationBell open={notificationsOpen} onToggle={onNotifications} onClose={onNotificationsClose} />
          <ThemeToggle />
          <Button variant="ghost" icon={Compass} aria-label="Guide" data-guide-button onClick={guide.open}>
            <span className="hidden md:inline">Guide</span>
          </Button>
          <div className="hidden md:block">
            <Button variant="ghost" icon={CircleHelp} aria-label="Keyboard shortcuts" onClick={onShortcuts} />
          </div>
        </div>
      </div>
    </header>
  );
}
