import { useEffect, useState } from "react";

/** "wait" until the element is first on screen, then "run" for good. The drawing itself is CSS (`.draw-x`, `.draw-y`). */
export function useDrawOnce() {
  const [element, ref] = useState<HTMLElement | null>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!element || seen) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) setSeen(true);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [element, seen]);
  return { ref, draw: seen ? "run" : "wait" };
}
