"use client";

import { cn } from "@/lib/cn";

interface Props<T extends string | number> {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  disabled?: boolean;
}

/** Radio group drawn as segments. Inner radius = outer radius minus the 2 px padding. */
export function SegmentedControl<T extends string | number>({ options, value, onChange, label, disabled }: Props<T>) {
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
              "press inline-flex h-6 items-center rounded-sm px-3 text-base font-medium disabled:cursor-not-allowed disabled:text-muted",
              active ? "bg-subtle text-primary" : "text-secondary hover:text-primary",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
