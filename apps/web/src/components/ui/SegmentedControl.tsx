"use client";

import { motion } from "motion/react";
import { useId } from "react";
import { cn } from "@/lib/cn";
import { SLIDE } from "@/lib/motion";

interface Props<T extends string | number> {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  disabled?: boolean;
}

/** Radio group drawn as segments; the thumb slides to the chosen one. Concentric: the outer 8 px radius less the 4 px padding is the inner 4 px. */
export function SegmentedControl<T extends string | number>({ options, value, onChange, label, disabled }: Props<T>) {
  const thumb = useId();
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex h-control shrink-0 whitespace-nowrap rounded-md border p-1">
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            onClick={() => onChange(option.value)}
            className={cn(
              "press hit inline-flex h-full items-center justify-center rounded-sm px-3 max-md:min-w-touch text-base font-medium disabled:cursor-not-allowed disabled:text-muted",
              active ? "text-accent-text" : "text-secondary hover:text-primary",
            )}
          >
            {active ? <motion.span layoutId={thumb} transition={SLIDE} aria-hidden className="absolute inset-0 rounded-sm bg-accent-soft" /> : null}
            <span className="relative">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
