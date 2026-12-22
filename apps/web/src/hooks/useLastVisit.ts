import { useEffect, useState } from "react";

const watched = new Set<string>();

/** When the tab was last left or reloaded after this page was seen; null on a first visit. */
export function useLastVisit(key: string): string | null {
  const [before, setBefore] = useState<string | null>(null);
  useEffect(() => {
    try {
      setBefore(localStorage.getItem(key));
    } catch {
      // Storage refused: every visit is a first one.
    }
    if (watched.has(key)) return;
    watched.add(key);
    // Never removed: a move to another page of the app is no leaving, and the tab may be closed from there.
    window.addEventListener("pagehide", () => {
      try {
        localStorage.setItem(key, new Date().toISOString());
      } catch {
        // As above.
      }
    });
  }, [key]);
  return before;
}
