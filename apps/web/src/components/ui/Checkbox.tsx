"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Tick } from "./Tick";

interface Props {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Visible label; when omitted pass `label` as the accessible name. */
  children?: ReactNode;
  label?: string;
  disabled?: boolean;
  /** Some of what it stands for is ticked. */
  mixed?: boolean;
}

/** A native checkbox (keyboard and form behaviour for free) drawn with tokens. */
export function Checkbox({ checked, onChange, children, label, disabled, mixed = false }: Props) {
  return (
    <label className={cn("hit inline-flex min-h-control items-center gap-2 text-base", disabled ? "cursor-not-allowed text-muted" : "cursor-pointer text-secondary")}>
      <input
        type="checkbox"
        ref={(input) => {
          if (input) input.indeterminate = mixed;
        }}
        className="peer sr-only"
        checked={checked}
        disabled={disabled}
        aria-label={children ? undefined : label}
        onChange={(event) => onChange(event.target.checked)}
      />
      <Tick checked={checked} mixed={mixed} disabled={disabled} />
      {children}
    </label>
  );
}
