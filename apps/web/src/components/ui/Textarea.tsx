import type { TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(
        "field w-full resize-y rounded-md px-3 py-2 text-base text-primary placeholder:text-muted disabled:cursor-not-allowed disabled:text-muted",
        className,
      )}
      {...rest}
    />
  );
}
