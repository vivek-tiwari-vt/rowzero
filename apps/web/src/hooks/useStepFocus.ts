import { useEffect, useRef } from "react";

/** When the step changes, scroll its container to the top and move focus to its heading. Not on first render. */
export function useStepFocus(step: number) {
  const top = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const previous = useRef(step);
  useEffect(() => {
    if (previous.current === step) return;
    previous.current = step;
    top.current?.scrollIntoView({ block: "start" });
    heading.current?.focus({ preventScroll: true });
  }, [step]);
  return { top, heading };
}
