import { useEffect, useLayoutEffect, useState } from "react";

/** The measured size of the element given `ref`; zeros until the first measurement. */
export function useSize() {
  const [element, ref] = useState<HTMLElement | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({ width: Math.floor(entry.contentRect.width), height: Math.floor(entry.contentRect.height) });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  // Resizing never glides: transitions are off while the marks take their new places.
  useLayoutEffect(() => {
    if (!element) return;
    element.dataset.still = "";
    // Reading a size makes the browser take those places now.
    void element.offsetWidth;
    delete element.dataset.still;
  }, [element, size.width]);
  return { ref, ...size };
}
