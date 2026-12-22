import { animate, useInView, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";

/** Under `LIVE_SLIDE`, so one slide runs into the next. */
const EVERY_MS = 1200;

/**
 * Made-up orders for a sample of the chart kit. `isRunning` while `ref` is on screen and nobody stopped it; `onOrder` is
 * then called once every 1.2 s, never under reduced motion. Without `onOrder` no clock runs.
 */
export function useSampleFeed(onOrder?: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref);
  const reduced = useReducedMotion();
  const [isStopped, setStopped] = useState(false);
  const [turn, setTurn] = useState(0);
  const latest = useRef(onOrder);
  useEffect(() => {
    latest.current = onOrder;
  });
  const isRunning = inView && !isStopped;
  const isFed = onOrder !== undefined;
  useEffect(() => {
    if (!isFed || !isRunning || reduced) return;
    // motion's clock, as timers live only in the stream hook.
    const wait = animate(0, 1, {
      duration: EVERY_MS / 1000,
      onComplete: () => {
        latest.current?.();
        setTurn((now) => now + 1);
      },
    });
    return () => wait.stop();
  }, [isFed, isRunning, reduced, turn]);
  return { ref, isRunning, isStopped, toggle: () => setStopped((now) => !now) };
}
