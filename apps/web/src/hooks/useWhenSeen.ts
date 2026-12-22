import { useCallback, useEffect, useRef } from "react";

/** A ref for an element: `run` hears each time it comes into view or leaves it. */
export function useWhenSeen(run: (seen: IntersectionObserverEntry) => void) {
  const latest = useRef(run);
  useEffect(() => {
    latest.current = run;
  });
  return useCallback((node: HTMLElement | null) => {
    if (!node) return;
    const observer = new IntersectionObserver((entries) => latest.current(entries.at(-1)!));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
}
