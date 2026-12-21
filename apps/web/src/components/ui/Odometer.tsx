"use client";

import { motion, useReducedMotion } from "motion/react";
import { cn } from "@/lib/cn";

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

interface Props {
  /** The figure already formatted by `lib/format.ts`, for example `$1,240` or `+$4,120`. */
  value: string;
  className?: string;
}

/** Digits roll to the new value in 250 ms; everything that is not a digit is set as it comes. Instant under reduced motion. */
export function Odometer({ value, className }: Props) {
  const reduced = useReducedMotion();
  const characters = [...value];
  return (
    <span aria-label={value} role="img" className={cn("num inline-flex", className)} style={{ lineHeight: 1 }}>
      {characters.map((character, index) => {
        // Keyed from the right so a digit keeps its column when the figure grows on the left.
        const key = characters.length - index;
        if (!/\d/.test(character)) {
          return (
            <span key={key} aria-hidden>
              {character}
            </span>
          );
        }
        return (
          <span key={key} aria-hidden className="inline-block overflow-hidden" style={{ height: "1em" }}>
            <motion.span className="flex flex-col" initial={false} animate={{ y: `${-Number(character) * 10}%` }} transition={reduced ? { duration: 0 } : { duration: 0.25, ease: [0.22, 1, 0.36, 1] }}>
              {DIGITS.map((digit) => (
                <span key={digit} style={{ height: "1em" }}>
                  {digit}
                </span>
              ))}
            </motion.span>
          </span>
        );
      })}
    </span>
  );
}
