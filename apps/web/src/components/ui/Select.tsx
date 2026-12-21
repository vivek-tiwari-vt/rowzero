"use client";

import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/cn";
import { Icon } from "./Icon";

interface Props<T extends string> {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  disabled?: boolean;
  className?: string;
}

export function Select<T extends string>({ options, value, onChange, label, disabled, className }: Props<T>) {
  return (
    <span className={cn("relative inline-flex w-full", className)}>
      <select
        aria-label={label}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value as T)}
        className="press h-control w-full appearance-none rounded-md border bg-subtle pl-3 pr-8 text-base text-primary hover:border-strong disabled:cursor-not-allowed disabled:text-muted"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-muted">
        <Icon as={ChevronDown} />
      </span>
    </span>
  );
}
