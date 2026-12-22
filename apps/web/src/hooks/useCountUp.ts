import { animate, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { EASE_OUT } from "@/lib/motion";

/** A figure that counts from what it showed to the new value in 500 ms. */
export function useCountUp(value: number | null): number | null {
  const [shown, setShown] = useState(value);
  const current = useRef(value);
  const reduced = useReducedMotion();
  useEffect(() => {
    const from = current.current;
    if (value === null || from === null || from === value || reduced) {
      current.current = value;
      setShown(value);
      return;
    }
    const controls = animate(from, value, {
      duration: 0.5,
      ease: EASE_OUT,
      onUpdate: (next) => {
        current.current = next;
        setShown(next);
      },
    });
    return () => controls.stop();
  }, [value, reduced]);
  return shown;
}
