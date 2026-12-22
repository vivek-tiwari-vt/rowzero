import { useRef, useState } from "react";
import { flushSync } from "react-dom";

const NAME = "chart-grow";

/**
 * Open and closed state of a full-size view, where the element given `ref` itself grows into the dialog and back. The
 * dialog takes the name in CSS while `data-growing` is set. Without View Transitions the dialog fades in as always.
 * `isGrown` stays set while a dialog that grew is open, or its own entrance would start once the growing is done.
 */
export function useGrow<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [isOpen, setOpen] = useState(false);
  const [isGrown, setGrown] = useState(false);
  const latest = useRef<ViewTransition | null>(null);
  const show = (open: boolean) => {
    const from = ref.current;
    if (!from || typeof document.startViewTransition !== "function" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setGrown(false);
      return setOpen(open);
    }
    const root = document.documentElement;
    root.dataset.growing = "";
    // One element may carry the name at a time: the card before opening and after closing.
    from.style.viewTransitionName = open ? NAME : "";
    const move = document.startViewTransition(() => {
      flushSync(() => {
        setOpen(open);
        setGrown(open);
      });
      from.style.viewTransitionName = open ? "" : NAME;
    });
    latest.current = move;
    void move.finished.finally(() => {
      // One cut short by the next (Escape while still growing) must leave that one's names alone.
      if (latest.current !== move) return;
      from.style.viewTransitionName = "";
      delete root.dataset.growing;
    });
  };
  return { ref, isOpen, isGrown, show };
}
