import type { TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(
        "w-full resize-y rounded-md border bg-subtle px-3 py-2 text-base text-primary placeholder:text-muted hover:border-strong disabled:cursor-not-allowed disabled:text-muted",
        className,
      )}
      {...rest}
    />
  );
}
