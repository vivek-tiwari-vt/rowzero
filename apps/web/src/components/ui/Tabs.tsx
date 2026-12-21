"use client";

import type { KeyboardEvent } from "react";
import { cn } from "@/lib/cn";

/** Shared look of a tab, also used by the link tabs in the top bar. */
export const tabClass = (active: boolean) =>
  cn(
    "press inline-flex h-full items-center border-b-2 px-3 text-base font-medium",
    active ? "border-accent text-primary" : "border-transparent text-secondary hover:text-primary",
  );

interface Props<T extends string> {
  items: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  className?: string;
}

/** The tab list only; the caller renders the panel (role="tabpanel"). Arrow keys move between tabs. */
export function Tabs<T extends string>({ items, value, onChange, label, className }: Props<T>) {
  const move = (event: KeyboardEvent, step: number) => {
    event.preventDefault();
    const at = items.findIndex((item) => item.value === value);
    const next = items[(at + step + items.length) % items.length];
    if (next) onChange(next.value);
  };
  return (
    <div
      role="tablist"
      aria-label={label}
      className={cn("flex h-toolbar items-stretch gap-2 border-b", className)}
      onKeyDown={(event) => {
        if (event.key === "ArrowRight") move(event, 1);
        if (event.key === "ArrowLeft") move(event, -1);
      }}
    >
      {items.map((item) => (
        <button
          key={item.value}
          type="button"
          role="tab"
          aria-selected={item.value === value}
          tabIndex={item.value === value ? 0 : -1}
          onClick={() => onChange(item.value)}
          className={tabClass(item.value === value)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
