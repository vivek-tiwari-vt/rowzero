"use client";

import { Mark } from "./Mark";
import { NavTabs } from "./NavTabs";
import { WorkspaceSwitcher } from "./WorkspaceSwitcher";
import { EngineBadge } from "./EngineBadge";
import { TokenFactoryBadge } from "./TokenFactoryBadge";
import { ThemeToggle } from "./ThemeToggle";
import { Button } from "@/components/ui/Button";
import { useHealth } from "@/hooks/useHealth";

export function TopBar({ onShortcuts }: { onShortcuts: () => void }) {
  const { health, error, loading } = useHealth();
  return (
    <header className="sticky top-0 z-40 grid h-bar shrink-0 grid-cols-[1fr_auto_1fr] items-stretch gap-4 border-b bg-panel px-4">
      <div className="flex items-center gap-4">
        <span className="inline-flex items-center gap-2 text-title font-semibold text-primary">
          <Mark />
          RowZero
        </span>
        <WorkspaceSwitcher />
      </div>
      <NavTabs />
      <div className="flex items-center justify-end gap-4 whitespace-nowrap">
        <EngineBadge health={health} error={error} loading={loading} />
        <TokenFactoryBadge health={health} loading={loading} />
        <ThemeToggle />
        <Button variant="ghost" aria-label="Keyboard shortcuts" onClick={onShortcuts}>
          ?
        </Button>
      </div>
    </header>
  );
}
