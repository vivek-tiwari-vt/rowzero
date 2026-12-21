import { useLayoutEffect, useRef, type RefObject } from "react";
import type { Decision } from "@/lib/api/types";

/**
 * Keeps the rows being read still: when rows arrive on top of a list scrolled away from the top, the scroll
 * offset grows by their height. At the top, new rows simply appear.
 */
export function useStickyScroll(scroller: RefObject<HTMLElement | null>, rows: readonly Decision[], rowHeight: number) {
  const firstId = useRef<string | null>(null);
  useLayoutEffect(() => {
    const previous = firstId.current;
    firstId.current = rows[0]?.id ?? null;
    const el = scroller.current;
    if (!previous || !el || el.scrollTop <= 0) return;
    const arrived = rows.findIndex((row) => row.id === previous);
    if (arrived > 0) el.scrollTop += arrived * rowHeight;
  }, [rows, scroller, rowHeight]);
}
