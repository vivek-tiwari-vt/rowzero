import { useEffect, useRef } from "react";

const FIRST = "select, input, textarea, button";

/** Moves focus to the first control inside the returned container when `open` turns true. */
export function useFocusOnOpen<T extends HTMLElement>(open: boolean) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (open) ref.current?.querySelector<HTMLElement>(FIRST)?.focus();
  }, [open]);
  return ref;
}
