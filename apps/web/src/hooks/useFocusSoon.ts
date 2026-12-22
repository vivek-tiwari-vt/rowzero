import { useCallback, useEffect, useRef } from "react";

/**
 * For a control that is removed by its own press: call the second value, and after the next render focus goes to
 * `selector` inside the returned element, or to the element itself.
 */
export function useFocusSoon<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const wanted = useRef<string | null>(null);
  useEffect(() => {
    if (wanted.current === null || !ref.current) return;
    const target = (wanted.current ? ref.current.querySelector<HTMLElement>(wanted.current) : null) ?? ref.current;
    wanted.current = null;
    target.focus({ preventScroll: true });
  });
  const soon = useCallback((selector = "") => {
    wanted.current = selector;
  }, []);
  return [ref, soon] as const;
}
