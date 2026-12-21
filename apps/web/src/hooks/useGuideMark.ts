import { useEffect, useRef } from "react";
import type { GuideStepId } from "@/lib/guide";
import { useGuide } from "@/state/guide";

/** Spread the result onto the element a tour step explains: while that step shows, it is outlined and scrolled into view. */
export function useGuideMark<T extends HTMLElement>(id: GuideStepId) {
  const ref = useRef<T>(null);
  const active = useGuide().stepId === id;
  useEffect(() => {
    if (!active) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    ref.current?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: still ? "auto" : "smooth" });
  }, [active]);
  return { ref, "data-guide-active": active ? "" : undefined };
}
