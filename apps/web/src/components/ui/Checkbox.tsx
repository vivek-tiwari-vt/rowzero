"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

interface Props {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Visible label; when omitted pass `label` as the accessible name. */
  children?: ReactNode;
  label?: string;
  disabled?: boolean;
}

/** A native checkbox (keyboard and form behaviour for free) drawn with tokens. */
export function Checkbox({ checked, onChange, children, label, disabled }: Props) {
  return (
    <label className={cn("hit inline-flex min-h-control items-center gap-2 text-base", disabled ? "cursor-not-allowed text-muted" : "cursor-pointer text-secondary")}>
      <input
        type="checkbox"
        className="peer sr-only"
        checked={checked}
        disabled={disabled}
        aria-label={children ? undefined : label}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span
        className={cn(
          "press inline-flex size-4 shrink-0 items-center justify-center rounded-sm border peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent",
          checked ? "border-accent bg-accent text-accent-contrast" : "border-strong bg-panel",
          disabled && "opacity-50",
        )}
      >
        {checked ? (
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden>
            <path d="M3 8.5 6.5 12 13 4.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        ) : null}
      </span>
      {children}
    </label>
  );
}
