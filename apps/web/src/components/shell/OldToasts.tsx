"use client";

import { useShowRow } from "@/hooks/useShowRow";
import { useNotifications } from "@/state/notifications";
import { ToastStack } from "./ToastStack";

/** The old screens' toasts, from their own in-browser list. Goes when the old pages go. */
export function OldToasts() {
  const { toasts, dismissToast } = useNotifications();
  const showRow = useShowRow();
  return (
    <ToastStack
      toasts={toasts.map((toast) => {
        const { action } = toast;
        return { ...toast, action: action ? { label: action.label, run: () => showRow(action) } : null };
      })}
      onDismiss={(id) => dismissToast(Number(id))}
    />
  );
}
