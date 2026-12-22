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

export function Switch({ checked, onChange, children, label, disabled }: Props) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={children ? undefined : label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="group hit inline-flex min-h-control min-w-control items-center justify-end gap-2 text-base text-secondary disabled:cursor-not-allowed disabled:text-muted"
    >
      <span className={cn("press inline-flex h-4 w-8 shrink-0 items-center rounded-full border p-px", checked ? "border-accent bg-accent" : "border-control bg-subtle group-enabled:group-hover:border-muted")}>
        <span className={cn("press size-3 rounded-full", checked ? "translate-x-4 bg-accent-contrast" : "bg-muted")} />
      </span>
      {children}
    </button>
  );
}
