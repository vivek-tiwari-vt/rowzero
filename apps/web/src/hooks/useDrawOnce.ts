import { useEffect, useState, type AnimationEvent } from "react";
import { cardDelay } from "@/lib/motion";

const waiting = new Map<Element, (order: number) => void>();
let observer: IntersectionObserver | undefined;

function forget(element: Element) {
  waiting.delete(element);
  observer?.unobserve(element);
}

/** One observer for all charts: those that come into view together are told their place in reading order. */
function watch(element: Element, start: (order: number) => void) {
  observer ??= new IntersectionObserver(
    (entries) =>
      entries
        .filter((entry) => entry.isIntersecting)
        // By card, not by chart: a title of two lines must not put a card behind its neighbour.
        .map(({ target }) => ({ target, box: (target.closest("[data-chart]") ?? target).getBoundingClientRect() }))
        .sort((a, b) => Math.round(a.box.top - b.box.top) || a.box.left - b.box.left)
        .forEach(({ target }, order) => {
          waiting.get(target)?.(order);
          forget(target);
        }),
    // Not a share of the chart, which a chart taller than the window would never reach.
    { rootMargin: "0px 0px -40px 0px" },
  );
  waiting.set(element, start);
  observer.observe(element);
  return () => forget(element);
}

/**
 * "wait" until the element is first on screen, "run" while it draws, "done" after. The drawing itself is CSS: put `ref`,
 * `data-draw={draw}`, `--draw-delay` and `onAnimationEnd` on the root of the chart.
 */
export function useDrawOnce() {
  const [element, ref] = useState<HTMLElement | null>(null);
  const [{ draw, delay }, set] = useState<{ draw: "wait" | "run" | "done"; delay: number }>({ draw: "wait", delay: 0 });
  useEffect(() => {
    if (!element || draw !== "wait") return;
    return watch(element, (order) => set({ draw: "run", delay: cardDelay(order) }));
  }, [element, draw]);
  // "done" leaves no animation to restart when React moves a row of a ranking.
  const onAnimationEnd = (event: AnimationEvent) => {
    if (event.target === event.currentTarget) set((now) => ({ ...now, draw: "done" }));
  };
  return { ref, draw, delay, onAnimationEnd };
}
