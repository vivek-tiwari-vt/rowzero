import type { InputHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

/** Single-line field. Pass `aria-label` or wrap it in a `<label>`. Numbers should carry `className="num text-right"`. */
export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        "field h-control w-full rounded-md px-3 text-base text-primary placeholder:text-muted disabled:cursor-not-allowed disabled:text-muted",
        className,
      )}
      {...rest}
    />
  );
}
