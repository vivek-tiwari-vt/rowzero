import { useReducedMotion, useSpring } from "motion/react";
import { FOLLOW } from "@/lib/motion";

/** A number that glides after its target. `isCut` puts it there at once, as reduced motion always does. */
export function useSpringTo() {
  const reduced = useReducedMotion();
  const value = useSpring(0, FOLLOW);
  const go = (to: number, isCut = false) => (isCut || reduced ? value.jump(to) : value.set(to));
  return { value, go };
}
