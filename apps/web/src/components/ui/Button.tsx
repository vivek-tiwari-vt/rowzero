"use client";

import type { LucideIcon } from "lucide-react";
import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/cn";
import { Icon } from "./Icon";

export type ButtonVariant = "primary" | "quiet" | "ghost" | "outline-warn" | "danger";

const VARIANT: Record<ButtonVariant, string> = {
  primary:
    "bg-action font-semibold text-action-contrast ring-1 ring-inset ring-action-edge hover:brightness-95 disabled:bg-subtle disabled:text-muted disabled:ring-0 disabled:hover:brightness-100",
  quiet: "border border-strong text-primary hover:bg-subtle disabled:text-muted disabled:hover:bg-transparent",
  ghost: "text-secondary hover:bg-subtle hover:text-primary disabled:text-muted disabled:hover:bg-transparent",
  "outline-warn": "border border-warn text-warn hover:bg-warn-bg disabled:border-strong disabled:text-muted disabled:hover:bg-transparent",
  danger: "text-critical hover:bg-critical-bg disabled:text-muted disabled:hover:bg-transparent",
};

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  /** Shows a spinner after 150 ms (CSS only), keeps the label, and ignores clicks meanwhile. */
  pending?: boolean;
  icon?: LucideIcon;
}

/** At most one `primary` per view. */
export function Button({ variant = "ghost", pending = false, icon, className, children, onClick, type = "button", ...rest }: Props) {
  return (
    <button
      type={type}
      aria-busy={pending || undefined}
      aria-disabled={pending || undefined}
      onClick={pending ? undefined : onClick}
      className={cn(
        "press hit inline-flex h-control shrink-0 whitespace-nowrap min-w-control select-none items-center justify-center gap-2 rounded-md px-3 text-base font-medium disabled:cursor-not-allowed",
        VARIANT[variant],
        className,
      )}
      {...rest}
    >
      {pending ? <span className="spinner" aria-hidden /> : icon ? <Icon as={icon} /> : null}
      {children}
    </button>
  );
}
