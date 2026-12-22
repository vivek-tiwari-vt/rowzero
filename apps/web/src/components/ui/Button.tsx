"use client";

import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Icon } from "./Icon";

// ghost is the quiet button (words only), quiet the hairline second choice beside a main one, danger a quiet one that
// turns red only when pointed at. Confirming what cannot be undone is `primary` (docs/03 2).
export type ButtonVariant = "primary" | "quiet" | "ghost" | "outline-warn" | "danger";

const VARIANT: Record<ButtonVariant, string> = {
  primary: "main-button bg-action font-semibold text-action-contrast hover:brightness-95 disabled:bg-subtle disabled:text-muted disabled:hover:brightness-100",
  quiet: "border border-strong text-primary hover:bg-subtle disabled:text-muted disabled:hover:bg-transparent",
  ghost: "text-secondary hover:bg-subtle hover:text-primary disabled:text-muted disabled:hover:bg-transparent",
  "outline-warn": "border border-warn text-warn hover:bg-warn-bg disabled:border-strong disabled:text-muted disabled:hover:bg-transparent",
  danger: "text-secondary hover:bg-critical-bg hover:text-critical disabled:text-muted disabled:hover:bg-transparent disabled:hover:text-muted",
};

const BASE = "press hit inline-flex h-control shrink-0 whitespace-nowrap min-w-control select-none items-center justify-center gap-2 rounded-md px-3 text-base font-medium";

/** A link that looks like a button, for going somewhere. */
export function ButtonLink({ href, variant = "quiet", className, children }: { href: string; variant?: ButtonVariant; className?: string; children: ReactNode }) {
  return (
    <Link href={href} className={cn(BASE, VARIANT[variant], className)}>
      {children}
    </Link>
  );
}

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
        BASE,
        "disabled:cursor-not-allowed",
        VARIANT[variant],
        pending && !icon && "words-away",
        className,
      )}
      {...rest}
    >
      {/* The width never changes: the spinner takes the icon's 16 px, or lies over the hidden words. */}
      {icon ? (
        pending ? <span className="spinner size-4" aria-hidden /> : <Icon as={icon} />
      ) : pending ? (
        <span className="absolute inset-0 flex items-center justify-center" aria-hidden>
          <span className="spinner" />
        </span>
      ) : null}
      {children}
    </button>
  );
}
