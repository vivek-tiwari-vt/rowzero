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

/** Radio group drawn as segments; the thumb slides to the chosen one. Inner radius = outer radius minus the 2 px padding. */
export function SegmentedControl<T extends string | number>({ options, value, onChange, label, disabled }: Props<T>) {
  const thumb = useId();
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex shrink-0 whitespace-nowrap rounded-md border p-0.5">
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
              "press relative inline-flex h-6 items-center rounded-sm px-3 text-base font-medium disabled:cursor-not-allowed disabled:text-muted",
              active ? "text-primary" : "text-secondary hover:text-primary",
            )}
          >
            {active ? <motion.span layoutId={thumb} transition={SLIDE} aria-hidden className="absolute inset-0 rounded-sm bg-subtle" /> : null}
            <span className="relative">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
