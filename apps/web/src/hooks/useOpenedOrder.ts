import { useEffect, useRef, type RefObject } from "react";

/**
 * Keeps the opened order's line in view, also when the table turns into the list. After closing, gives its button the
 * focus if the one that had it is gone.
 */
export function useOpenedOrder(scroller: RefObject<HTMLElement | null>, openId: string | null, narrow: boolean, reveal: (id: string) => void) {
  const latest = useRef(reveal);
  const was = useRef(openId);
  const closed = useRef<string | null>(null);
  useEffect(() => {
    latest.current = reveal;
  });
  useEffect(() => {
    if (openId) latest.current(openId);
    closed.current = openId ? null : (was.current ?? closed.current);
    was.current = openId;
    if (!closed.current || document.activeElement !== document.body) return;
    scroller.current?.querySelector<HTMLElement>(`[data-order='${CSS.escape(closed.current)}'] button`)?.focus({ preventScroll: true });
  }, [openId, narrow, scroller]);
}
