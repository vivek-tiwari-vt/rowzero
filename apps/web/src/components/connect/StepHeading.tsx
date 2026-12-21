import type { ReactNode, RefObject } from "react";

/** The step's heading; it takes focus when the step opens. */
export function StepHeading({ headingRef, children }: { headingRef: RefObject<HTMLHeadingElement | null>; children: ReactNode }) {
  return (
    <h2 ref={headingRef} tabIndex={-1} className="text-title font-semibold text-primary focus-visible:outline-none">
      {children}
    </h2>
  );
}
