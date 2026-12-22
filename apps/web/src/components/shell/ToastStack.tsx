"use client";

import { X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState, type CSSProperties } from "react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { SLIDE } from "@/lib/motion";
import type { NotificationTone } from "@/lib/notifications";
import { stackToasts, toastMs } from "@/lib/toasts";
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
 * Three toasts at the bottom right, the rest waiting behind; the pointer or the keyboard fans them out and stops their clocks. Longer words
 * stay longer, the same words again count up, and an error stays until closed. A CSS animation is the clock.
 */
export function ToastStack({ toasts, onDismiss }: { toasts: readonly Toast[]; onDismiss: (id: Toast["id"]) => void }) {
  const [fanned, setFanned] = useState(false);
  const shown = stackToasts(toasts).slice(0, 3);
  const fannedHeight = shown.length * (TOAST_HEIGHT + GAP) - GAP;

  // Closing the last one removes the focused button without a blur.
  if (fanned && shown.length === 0) setFanned(false);

  return (
    <section aria-label="Recent notifications" aria-live="polite" className="toast-stack pointer-events-none fixed bottom-18 right-4 z-50 w-notify max-w-layer md:bottom-4">
      <ol
        className={cn("relative", shown.length > 0 && "pointer-events-auto")}
        style={{ height: fanned && shown.length > 0 ? fannedHeight : TOAST_HEIGHT }}
        onPointerEnter={() => setFanned(true)}
        onPointerLeave={(event) => setFanned(event.currentTarget.querySelector(":focus-visible") !== null)}
        onFocus={(event) => {
          if (event.target.matches(":focus-visible")) setFanned(true);
        }}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setFanned(event.currentTarget.matches(":hover"));
        }}
      >
        <AnimatePresence initial={false}>
          {shown.map(({ key, toast, times, ids }, index) => {
            const dismiss = () => ids.forEach(onDismiss);
            const stays = toast.tone === "critical";
            return (
              <motion.li
                key={key}
                initial={{ y: 48, opacity: 0, scale: 0.96 }}
                animate={{ y: fanned ? -index * (TOAST_HEIGHT + GAP) : -index * PEEK, opacity: 1, scale: fanned ? 1 : 1 - index * 0.04 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={SLIDE}
                style={{ zIndex: shown.length - index, transformOrigin: "bottom center" }}
                className="absolute inset-x-0 bottom-0 h-toast"
              >
                {/* Keyed by the count, so the same news again starts the clock over. */}
                <div
                  key={times}
                  onAnimationEnd={(event) => {
                    if (event.target === event.currentTarget) dismiss();
                  }}
                  style={{ "--toast-hold": `${toastMs(toast.title + toast.detail)}ms` } as CSSProperties}
                  className={cn("flex h-full items-center gap-3 rounded-lg bg-elevated px-3 shadow-float", !stays && "toast-life")}
                >
                  <NotificationIcon tone={toast.tone} />
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-base font-medium text-primary" title={toast.title}>
                      {toast.title}
                    </p>
                    <p className="truncate text-dense text-secondary" title={toast.detail}>
                      {times > 1 ? <span className="num">{times} times. </span> : null}
                      {toast.detail}
                    </p>
                  </div>
                  {toast.action ? (
                    <Button
                      variant="ghost"
                      className="text-accent-text"
                      onClick={() => {
                        toast.action?.run();
                        dismiss();
                      }}
                    >
                      {toast.action.label}
                    </Button>
                  ) : null}
                  {stays ? (
                    <Button
                      variant="ghost"
                      icon={X}
                      aria-label="Close"
                      onClick={(event) => {
                        // On to the next toast, so the keyboard keeps its place.
                        const item = event.currentTarget.closest("li");
                        (item?.nextElementSibling ?? item?.previousElementSibling)?.querySelector("button")?.focus();
                        dismiss();
                      }}
                    />
                  ) : null}
                </div>
              </motion.li>
            );
          })}
        </AnimatePresence>
      </ol>
    </section>
  );
}
