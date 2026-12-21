"use client";

import { X } from "lucide-react";
import type { ReactNode } from "react";
import { useDialog } from "@/hooks/useDialog";
import { Button } from "./Button";

interface Props {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}

/** Native <dialog>: focus is trapped, Escape and a click on the scrim close it, modals fade and rise 8 px. */
export function Modal({ open, onClose, title, children }: Props) {
  const ref = useDialog(open, onClose);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="layer-modal m-auto w-full max-w-modal rounded-lg bg-elevated p-0 text-primary shadow-float"
    >
      <div className="flex flex-col gap-4 p-4">
        <header className="flex items-center justify-between gap-4">
          <h2 className="text-title font-semibold">{title}</h2>
          <Button variant="ghost" icon={X} aria-label="Close" onClick={onClose} />
        </header>
        {children}
      </div>
    </dialog>
  );
}
