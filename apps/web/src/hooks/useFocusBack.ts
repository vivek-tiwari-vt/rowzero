import { useLayoutEffect, useRef, type RefObject } from "react";

/**
 * A layer that closes takes the focused element with it. Then focus goes back to the control in `ref` that opened it;
 * focus that has already moved somewhere else stays there.
 */
export function useFocusBack(ref: RefObject<HTMLElement | null>, open: boolean) {
  const was = useRef(open);
  useLayoutEffect(() => {
    const closed = was.current && !open;
    was.current = open;
    if (!closed) return;
    const at = document.activeElement;
    if (at === document.body || ref.current?.contains(at)) ref.current?.querySelector<HTMLElement>("button, [href]")?.focus({ preventScroll: true });
  }, [open, ref]);
}
