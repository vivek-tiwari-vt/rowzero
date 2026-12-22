import { animate, useReducedMotion } from "motion/react";
import { useLayoutEffect, useRef } from "react";
import { between, outline, trace, type Traced } from "@/lib/morph";
import { EASE_OUT, MOVE } from "@/lib/motion";
import type { Point } from "@/lib/paths";

/**
 * Glides a path from what is on screen to `d`, whose edges (one for a line, two for an area) are `edges`. React renders
 * the end; the frames between go straight to the page.
 */
export function useMorph(d: string, edges: readonly (readonly (Point | null)[])[], width: number) {
  const path = useRef<SVGPathElement>(null);
  const latest = useRef(edges);
  const shown = useRef<{ edges: Traced[]; width: number; d?: string } | null>(null);
  const reduced = useReducedMotion();
  useLayoutEffect(() => {
    latest.current = edges;
  });
  useLayoutEffect(() => {
    const node = path.current;
    const from = shown.current;
    if (!node || from?.d === d) return;
    const to = latest.current.map(trace);
    const settle = () => {
      shown.current = { edges: to, width, d };
      node.setAttribute("d", d);
    };
    // First drawing, another width, reduced motion, or too few points: no movement.
    const steps = !from || from.width !== width || reduced ? [] : to.map((edge, i) => between(from.edges[i] ?? [], edge));
    if (!steps.length || steps.some((step) => !step)) return settle();
    const frame = (t: number) => {
      const now = steps.map((step) => step!(t));
      shown.current = { edges: now, width };
      node.setAttribute("d", outline(now));
    };
    // Before the browser paints, or the new shape would flash for one frame.
    frame(0);
    const run = animate(0, 1, { duration: MOVE / 1000, ease: EASE_OUT, onUpdate: frame, onComplete: settle });
    return () => run.stop();
  }, [d, width, reduced]);
  return path;
}
