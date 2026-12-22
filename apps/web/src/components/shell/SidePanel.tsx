"use client";

import { X } from "lucide-react";
import { motion } from "motion/react";
import type { ReactNode } from "react";
import { Group, Panel, Separator, useDefaultLayout } from "react-resizable-panels";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { useMinWidth } from "@/hooks/useMinWidth";
import { useReturnFocus } from "@/hooks/useReturnFocus";
import { PANEL } from "@/lib/motion";

interface Props {
  open: boolean;
  onClose: () => void;
  title: string;
  panel: ReactNode;
  /** The page it opens beside. */
  children: ReactNode;
}

/**
 * 360 to 760 px beside the page, dragged and remembered; a full sheet on a phone. Focus moves in, and back on close.
 * Make it the page's outermost element: it takes the full height of its parent, and each side scrolls itself.
 */
export function SidePanel({ open, onClose, title, panel, children }: Props) {
  const wide = useMinWidth(768);
  const aside = useReturnFocus<HTMLElement>(open && wide);
  const layout = useDefaultLayout({ id: "rowzero-side", panelIds: open && wide ? ["main", "side"] : ["main"] });
  return (
    <>
      <Group id="rowzero-side" orientation="horizontal" defaultLayout={layout.defaultLayout} onLayoutChanged={layout.onLayoutChanged}>
        <Panel id="main">{children}</Panel>
        {open && wide ? (
          <>
            <Separator aria-label="Panel width" className="handle" />
            <Panel id="side" defaultSize="440px" minSize="360px" maxSize="760px" groupResizeBehavior="preserve-pixel-size">
              <motion.aside
                {...PANEL}
                ref={aside}
                tabIndex={-1}
                aria-label={title}
                onKeyDown={(event) => {
                  // A chart that used Escape for its tooltip has said so; in a dialog opened from here it closes the dialog.
                  if (event.key === "Escape" && !event.defaultPrevented && !(event.target as Element).closest("dialog")) onClose();
                }}
                className="gutter flex h-full flex-col gap-4 overflow-y-auto bg-panel p-card"
              >
                <header className="flex items-center justify-between gap-4">
                  <h2 className="min-w-0 break-words text-title font-semibold text-primary">{title}</h2>
                  <Button variant="ghost" icon={X} aria-label="Close" onClick={onClose} />
                </header>
                {panel}
              </motion.aside>
            </Panel>
          </>
        ) : null}
      </Group>
      {wide ? null : (
        <Modal open={open} onClose={onClose} title={title} isSheet>
          {panel}
        </Modal>
      )}
    </>
  );
}
