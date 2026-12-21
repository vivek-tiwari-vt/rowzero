"use client";

import { useState, type ReactNode } from "react";
import { useShortcuts } from "@/hooks/useShortcuts";
import { ContextRibbon } from "./ContextRibbon";
import { ShortcutsModal } from "./ShortcutsModal";
import { ToastRegion } from "./ToastRegion";
import { TopBar } from "./TopBar";

/** The app frame: top bar, optional ribbon, and the screen in `main`, which fills the rest of the viewport. */
export function Shell({ children }: { children: ReactNode }) {
  const [shortcuts, setShortcuts] = useState(false);
  useShortcuts({ "?": () => setShortcuts(true) });
  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <TopBar onShortcuts={() => setShortcuts(true)} />
      <ContextRibbon />
      <main className="min-h-0 flex-1 overflow-auto">{children}</main>
      <ShortcutsModal open={shortcuts} onClose={() => setShortcuts(false)} />
      <ToastRegion />
    </div>
  );
}
