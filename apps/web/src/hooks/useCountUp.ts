import { animate, useReducedMotion } from "motion/react";
import { useLayoutEffect, useRef } from "react";
import { EASE_OUT, MOVE } from "@/lib/motion";

/**
 * Counts the element given the ref from the figure it showed to the new one, without rendering React. The caller renders
 * `format(value)` in it as one string, which is what stays.
 */
export function useCountUp<T extends HTMLElement>(value: number | null, format: (value: number) => string) {
  const node = useRef<T>(null);
  const current = useRef(value);
  const write = useRef(format);
  const reduced = useReducedMotion();
  useLayoutEffect(() => {
    write.current = format;
  });
  useLayoutEffect(() => {
    const from = current.current;
    current.current = value;
    const element = node.current;
    if (!element || value === null) return;
    // `stop()` runs one last tick, which would write over what React has just rendered.
    let isLive = true;
    const show = (next: number) => {
      if (!isLive) return;
      current.current = next;
      element.textContent = write.current(next);
    };
    if (from === null || from === value || reduced) return show(value);
    show(from);
    const run = animate(from, value, { duration: MOVE / 1000, ease: EASE_OUT, onUpdate: show, onComplete: () => show(value) });
    return () => {
      isLive = false;
      run.stop();
    };
  }, [value, reduced]);
  return node;
}
