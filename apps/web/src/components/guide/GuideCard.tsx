"use client";

import { motion, useReducedMotion } from "motion/react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { GUIDE_STEPS, LAST_STEP } from "@/lib/guide";
import { SLIDE } from "@/lib/motion";
import { useGuide } from "@/state/guide";

/** The tour's card. From 768 px it floats at the bottom left; below that it is the shell column's last row, so the screen shrinks instead of being covered. */
export function GuideCard() {
  const { index, step, close, next, back } = useGuide();
  const still = useReducedMotion();
  if (index === null || !step) return null;
  return (
    <section
      role="dialog"
      aria-label="Guided tour"
      className={cn(
        "flex max-h-[40dvh] shrink-0 flex-col gap-3 overflow-y-auto border-t bg-panel p-4",
        "md:fixed md:bottom-4 md:left-4 md:z-40 md:max-h-none md:w-guide md:rounded-lg md:border md:shadow-float",
      )}
    >
      <div className="flex items-center justify-between">
        <span className="num text-dense text-secondary">
          {index + 1} of {GUIDE_STEPS.length}
        </span>
        <Button variant="ghost" onClick={close}>
          End tour
        </Button>
      </div>
      <div aria-live="polite">
        <motion.div key={step.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={still ? { duration: 0 } : SLIDE} className="flex flex-col gap-1">
          <h2 className="text-title font-semibold text-primary">{step.title}</h2>
          <p className="text-base text-secondary">{step.body}</p>
        </motion.div>
      </div>
      <div aria-hidden className="flex gap-1">
        {GUIDE_STEPS.map((each, at) => (
          <span key={each.id} className={cn("h-track flex-1 rounded-full", at <= index ? "bg-accent" : "bg-subtle")} />
        ))}
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" disabled={index === 0} onClick={back}>
          Back
        </Button>
        <Button variant="primary" data-guide-next onClick={next}>
          {index === LAST_STEP ? "Done" : "Next"}
        </Button>
      </div>
    </section>
  );
}
