"use client";

import { motion } from "motion/react";
import { useId, type KeyboardEvent } from "react";
import { cn } from "@/lib/cn";
import { SLIDE } from "@/lib/motion";

/** Shared look of a tab, also used by the link tabs in the top bar. The underline is a `TabUnderline` inside the active tab. */
export const tabClass = (active: boolean) =>
  cn(
    "press relative inline-flex h-full items-center px-3 text-base font-medium",
    active ? "text-primary" : "text-secondary hover:text-primary",
  );

/** The 2 px accent underline. Every tab of one list renders it when active under the same `group`, and it slides between them. */
export function TabUnderline({ group, className }: { group: string; className?: string }) {
  return <motion.span layoutId={group} transition={SLIDE} aria-hidden className={cn("absolute inset-x-3 -bottom-px h-0.5 bg-accent-text", className)} />;
}

interface Props<T extends string> {
  items: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  className?: string;
}

/** The tab list only; the caller renders the panel (role="tabpanel"). Arrow keys move between tabs. */
export function Tabs<T extends string>({ items, value, onChange, label, className }: Props<T>) {
  const group = useId();
  const move = (event: KeyboardEvent<HTMLElement>, step: number) => {
    event.preventDefault();
    const at = items.findIndex((item) => item.value === value);
    const to = (at + step + items.length) % items.length;
    if (items[to]) onChange(items[to].value);
    event.currentTarget.querySelectorAll<HTMLElement>("[role=tab]")[to]?.focus();
  };
  return (
    <div
      role="tablist"
      aria-label={label}
      className={cn("box-content flex h-toolbar items-stretch gap-2 border-b", className)}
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
          {item.value === value ? <TabUnderline group={group} /> : null}
        </button>
      ))}
    </div>
  );
}
