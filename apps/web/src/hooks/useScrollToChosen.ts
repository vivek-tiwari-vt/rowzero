import { useEffect, useRef } from "react";
import { follows, type Spot } from "@/lib/orders/follow";

/** Keeps the returned element in view inside its `data-scrolls` box while it is the chosen one, never moving the page. */
export function useScrollToChosen<T extends HTMLElement>(chosen: boolean, place: number) {
  const ref = useRef<T>(null);
  const was = useRef<Spot | null>(null);
  // Every commit: rows can move under it while `place` stays, and the next comparison starts from where it is now.
  useEffect(() => {
    const node = ref.current;
    const box = node?.closest("[data-scrolls]");
    if (!chosen || !node || !box) {
      was.current = null;
      return;
    }
    const item = node.getBoundingClientRect();
    const frame = box.getBoundingClientRect();
    const now = { at: item.top - frame.top + box.scrollTop, place };
    const scroll = follows(was.current, now, item.height, box);
    was.current = now;
    if (scroll) box.scrollTop += Math.min(0, item.top - frame.top) + Math.max(0, item.bottom - frame.bottom);
  });
  return ref;
}
