import { cn } from "@/lib/cn";

/** A line of text that is on its way, as tall as the text of `size`. */
export function WaitingLine({ size }: { size: "text-base" | "text-dense" | "text-micro" }) {
  return (
    <span aria-hidden className={cn("block", size)}>
      <span className="inline-block w-3/4 rounded-sm bg-subtle">&nbsp;</span>
    </span>
  );
}
