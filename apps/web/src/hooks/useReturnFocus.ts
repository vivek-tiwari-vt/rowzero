import { useEffect, useRef } from "react";

/** Moves focus into the returned element while `open`, and back to where it was when it closes. */
export function useReturnFocus<T extends HTMLElement>(open: boolean) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // Without preventScroll, focusing something tall throws the page to the top.
    ref.current?.focus({ preventScroll: true });
    return () => before?.focus({ preventScroll: true });
  }, [open]);
  return ref;
}
