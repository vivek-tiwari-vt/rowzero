"use client";

import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { SLIDE } from "@/lib/motion";
import type { NotificationTone } from "@/lib/notifications";
import { NotificationIcon } from "./NotificationIcon";

const TOAST_HEIGHT = 80;
const GAP = 8;
const PEEK = 8;

export interface Toast {
  id: string | number;
  tone: NotificationTone;
  title: string;
  detail: string;
  action?: { label: string; run: () => void } | null;
}

/**
 * Up to three toasts at the bottom right. Newest in front; older ones scale back behind it and the stack fans out on hover.
 * Each leaves after 5 s: a CSS animation ends and `onAnimationEnd` removes it, and hovering pauses it.
 */
export function ToastStack({ toasts, onDismiss }: { toasts: readonly Toast[]; onDismiss: (id: Toast["id"]) => void }) {
  const [fanned, setFanned] = useState(false);
  const fannedHeight = toasts.length * (TOAST_HEIGHT + GAP) - GAP;

  return (
    <section aria-label="Recent notifications" aria-live="polite" className="toast-stack pointer-events-none fixed bottom-18 md:bottom-4 right-4 z-50 w-notify">
      <ol
        className={cn("relative", toasts.length > 0 && "pointer-events-auto")}
        style={{ height: fanned && toasts.length > 0 ? fannedHeight : TOAST_HEIGHT }}
        onPointerEnter={() => setFanned(true)}
        onPointerLeave={() => setFanned(false)}
      >
        <AnimatePresence initial={false}>
          {toasts.map((toast, index) => (
            <motion.li
              key={toast.id}
              initial={{ y: 48, opacity: 0, scale: 0.96 }}
              animate={{ y: fanned ? -index * (TOAST_HEIGHT + GAP) : -index * PEEK, opacity: 1, scale: fanned ? 1 : 1 - index * 0.04 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={SLIDE}
              style={{ zIndex: toasts.length - index, transformOrigin: "bottom center" }}
              className="absolute inset-x-0 bottom-0 h-toast"
            >
              <div
                onAnimationEnd={(event) => {
                  if (event.target === event.currentTarget) onDismiss(toast.id);
                }}
                className="toast-life flex h-full items-center gap-3 rounded-lg bg-elevated px-3 shadow-float"
              >
                <NotificationIcon tone={toast.tone} />
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 text-base font-medium text-primary" title={toast.title}>
                    {toast.title}
                  </p>
                  <p className="truncate text-dense text-secondary" title={toast.detail}>
                    {toast.detail}
                  </p>
                </div>
                {toast.action ? (
                  <Button
                    variant="ghost"
                    className="text-accent-text"
                    onClick={() => {
                      toast.action?.run();
                      onDismiss(toast.id);
                    }}
                  >
                    {toast.action.label}
                  </Button>
                ) : null}
              </div>
            </motion.li>
          ))}
        </AnimatePresence>
      </ol>
    </section>
  );
}
