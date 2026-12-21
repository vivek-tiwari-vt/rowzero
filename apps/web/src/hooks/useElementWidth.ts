import { useCallback, useEffect, useState } from "react";

/** Width in px of the element the returned ref callback is attached to; 0 until it is measured. */
export function useElementWidth() {
  const [element, setElement] = useState<HTMLElement | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry?.contentRect.width ?? 0)));
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return { ref: useCallback((node: HTMLElement | null) => setElement(node), []), width };
}
