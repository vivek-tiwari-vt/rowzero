"use client";

import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { motion } from "motion/react";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Group, Panel, Separator, useDefaultLayout, usePanelRef } from "react-resizable-panels";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Note } from "@/components/ui/Note";
import { PageColumn } from "@/components/ui/PageColumn";
import { useMinWidth } from "@/hooks/useMinWidth";
import { useScrolledUnder } from "@/hooks/useScrolledUnder";
import { cn } from "@/lib/cn";
import { MENU, PAGE } from "@/lib/motion";
import { isNarrowPage } from "@/lib/pages";
import { useAccount } from "@/state/account";
import { useWorkspace } from "@/state/workspace";
import { AppTopBar } from "./AppTopBar";
import { BottomBar } from "./BottomBar";
import { FeedToasts } from "./FeedToasts";
import { Mark } from "./Mark";
import { Menu } from "./Menu";
import { StopStrip } from "./StopStrip";

/** Menu, top bar and page. Only the page column scrolls. */
export function AppFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const wide = useMinWidth(768);
  const menu = usePanelRef();
  const [folded, setFolded] = useState(false);
  const layout = useDefaultLayout({ id: "rowzero-menu", panelIds: wide ? ["menu", "page"] : ["page"] });
  const { error, refresh, refreshWorkspaces } = useWorkspace();
  const { reload } = useAccount();
  const { under, onScroll } = useScrolledUnder(pathname);

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <a href="#content" className="sr-only focus:not-sr-only focus:p-2 focus:text-accent-text">
        Skip to the page
      </a>
      <Group id="rowzero-menu" orientation="horizontal" defaultLayout={layout.defaultLayout} onLayoutChanged={layout.onLayoutChanged} className="min-h-0 flex-1">
        {wide ? (
          <>
            <Panel
              id="menu"
              panelRef={menu}
              defaultSize="232px"
              minSize="200px"
              maxSize="300px"
              collapsible
              collapsedSize="56px"
              groupResizeBehavior="preserve-pixel-size"
              onResize={(size) => setFolded(size.inPixels < 200)}
            >
              <motion.div {...MENU} data-rail className="flex h-full flex-col bg-rail">
                <div className={cn("flex h-bar shrink-0 items-center justify-between gap-2 pr-3 text-title font-semibold text-rail-text", folded ? "pl-3" : "pl-4")}>
                  {folded ? null : (
                    <span className="inline-flex items-center gap-2">
                      <Mark onRail />
                      RowZero
                    </span>
                  )}
                  <button
                    type="button"
                    aria-label={folded ? "Open the menu" : "Fold the menu"}
                    onClick={() => (folded ? menu.current?.expand() : menu.current?.collapse())}
                    className="press inline-flex size-8 items-center justify-center rounded-md text-rail-quiet hover:bg-rail-raised hover:text-rail-text"
                  >
                    <Icon as={folded ? PanelLeftOpen : PanelLeftClose} />
                  </button>
                </div>
                <Menu folded={folded} />
              </motion.div>
            </Panel>
            <Separator aria-label="Menu width" className="handle" />
          </>
        ) : null}
        <Panel id="page">
          <div className="flex h-full min-w-0 flex-col">
            <AppTopBar under={under} />
            <StopStrip />
            <main id="content" onScrollCapture={onScroll} className="gutter min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
              {error ? (
                <PageColumn isNarrow={isNarrowPage(pathname)} className="items-start gap-2 pb-0">
                  <Note tone="warn" title={error.status === 0 ? "The service cannot be reached" : "This business could not be opened"} role="alert">
                    {error.status === 0 ? "What is shown may be out of date. Check your connection, then try again." : error.detail}
                  </Note>
                  <Button
                    variant="quiet"
                    onClick={() => {
                      void refresh();
                      void refreshWorkspaces();
                      void reload();
                    }}
                  >
                    Try again
                  </Button>
                </PageColumn>
              ) : null}
              {/* h-full: a SidePanel is as tall as the window, and each of its sides scrolls itself. */}
              <motion.div key={pathname} {...PAGE} className="h-full">
                {children}
              </motion.div>
            </main>
          </div>
        </Panel>
      </Group>
      <BottomBar />
      <FeedToasts />
    </div>
  );
}
