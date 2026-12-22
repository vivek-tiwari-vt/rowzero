"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

interface Props {
  /** Radios with the same name form one group, and the arrow keys move between them. */
  name: string;
  checked: boolean;
  onChange: () => void;
  children?: ReactNode;
  label?: string;
  disabled?: boolean;
}

export function Radio({ name, checked, onChange, children, label, disabled }: Props) {
  return (
    <label className={cn("hit inline-flex min-h-control items-center gap-2 text-base", disabled ? "cursor-not-allowed text-muted" : "cursor-pointer text-secondary")}>
      <input
        type="radio"
        name={name}
        className="peer sr-only"
        checked={checked}
        disabled={disabled}
        aria-label={children ? undefined : label}
        onChange={onChange}
      />
      <span
        className={cn(
          "press inline-flex size-4 shrink-0 items-center justify-center rounded-full border bg-panel peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent",
          checked ? "border-accent" : "border-control",
          disabled && "opacity-50",
        )}
      >
        {checked ? <span className="size-2 rounded-full bg-accent" /> : null}
      </span>
      {children}
    </label>
  );
}
