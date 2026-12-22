import { animate, useReducedMotion } from "motion/react";
import { useLayoutEffect, useRef } from "react";
import { between, startFrom, type Frame } from "@/lib/liveLine";
import { LIVE_SLIDE } from "@/lib/motion";

/** Takes a live chart from what it shows to `target` outside React: `draw` writes the DOM. Nothing runs once it is there. */
export function useGlide({ edge, low, high }: Frame, draw: (frame: Frame) => void) {
  const shown = useRef<Frame | null>(null);
  const latest = useRef(draw);
  const reduced = useReducedMotion();
  // After every commit, so a mark React has just added gets its place before it is painted.
  useLayoutEffect(() => {
    latest.current = draw;
    if (shown.current) draw(shown.current);
  });
  useLayoutEffect(() => {
    const to = { edge, low, high };
    const from = reduced ? to : startFrom(shown.current, to);
    const show = (share: number) => {
      shown.current = between(from, to, share);
      latest.current(shown.current);
    };
    show(0);
    if (from.edge === edge && from.low === low && from.high === high) return;
    const glide = animate(0, 1, { duration: LIVE_SLIDE / 1000, ease: "linear", onUpdate: show });
    return () => glide.stop();
  }, [edge, low, high, reduced]);
  return shown;
}
