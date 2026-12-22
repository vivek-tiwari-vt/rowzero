"use client";

import { useParts } from "@/hooks/useParts";
import { liveState } from "@/lib/live";
import { useStream } from "@/state/stream";
import { AccountMenu } from "./AccountMenu";
import { Bell } from "./Bell";
import { BusinessSwitcher } from "./BusinessSwitcher";
import { LiveState } from "./LiveState";
import { Search } from "./Search";
import { ThemeToggle } from "./ThemeToggle";

export function AppTopBar() {
  const { connection, activity } = useStream().state;
  const changed = activity.find((line) => line.kind === "part_down" || line.kind === "part_up");
  const parts = useParts(changed?.id ?? "");
  const live = liveState(connection, parts.data ?? []);
  return (
    <>
      <header className="relative flex h-bar shrink-0 items-center gap-1 border-b bg-panel px-2 md:gap-2 md:px-4">
        <div className="flex min-w-0 flex-1">
          <BusinessSwitcher />
        </div>
        <Search />
        <LiveState live={live} />
        <Bell />
        {/* On a phone the theme is under More, and the business name gets the room. */}
        <span className="hidden md:contents">
          <ThemeToggle />
        </span>
        <AccountMenu />
      </header>
      {/* A phone's bar has room for the icon only, so what is wrong is written under it. */}
      {live.tone === "warn" ? (
        <p aria-hidden className="shrink-0 bg-warn-bg px-4 py-1 text-dense text-primary md:hidden">
          {live.text}
        </p>
      ) : null}
    </>
  );
}
