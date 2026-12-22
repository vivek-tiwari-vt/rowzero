"use client";

import { X } from "lucide-react";
import type { ReactNode } from "react";
import { useDialog } from "@/hooks/useDialog";
import { cn } from "@/lib/cn";
import { Button } from "./Button";

interface Props {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  /** As wide as a page, for a chart at full size. */
  isWide?: boolean;
  /** The whole screen, for a side panel on a phone. */
  isSheet?: boolean;
}

/** Native <dialog>: focus is trapped, Escape and a click on the scrim close it, modals fade and rise 8 px. */
export function Modal({ open, onClose, title, children, isWide = false, isSheet = false }: Props) {
  const ref = useDialog(open, onClose);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className={cn("layer-modal m-auto w-full rounded-lg bg-elevated p-0 text-primary shadow-float", isWide ? "max-w-page" : "max-w-modal", isSheet && "m-0 h-dvh max-h-full max-w-full rounded-none")}
    >
      <div className="flex flex-col gap-4 p-4">
        <header className="flex items-center justify-between gap-4">
          <h2 className="min-w-0 break-words text-title font-semibold">{title}</h2>
          <Button variant="ghost" icon={X} aria-label="Close" onClick={onClose} />
        </header>
        {children}
      </div>
    </dialog>
  );
}
