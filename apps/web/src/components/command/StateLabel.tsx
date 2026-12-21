import { Check } from "lucide-react";
import { Icon } from "@/components/ui/Icon";
import { cn } from "@/lib/cn";
import { stateView, type Status } from "@/lib/decision";

const TEXT = { neutral: "text-muted", warn: "text-warn", critical: "text-critical", safe: "text-safe" } as const;

/** The state of a decision as a word (plus a check once an action was taken); hue only backs the word up. */
export function StateLabel({ status, className }: { status: Status; className?: string }) {
  const view = stateView(status);
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap text-dense font-medium", TEXT[view.tone], className)}>
      {view.done ? <Icon as={Check} /> : null}
      {view.label}
    </span>
  );
}
