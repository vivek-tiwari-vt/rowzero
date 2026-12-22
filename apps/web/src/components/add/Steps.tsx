import { Check } from "lucide-react";
import { Icon } from "@/components/ui/Icon";
import { cn } from "@/lib/cn";

export type Step = 1 | 2 | 3;
const LABELS = ["Choose a file", "Check the columns", "Say what trouble is"] as const;

interface Props {
  step: Step;
  /** Which steps may be opened: one is open once the one before it is complete. */
  open: readonly boolean[];
  onStep: (step: Step) => void;
}

/** The three steps as one progress line. Numbered, because they are a real sequence. */
export function Steps({ step, open, onStep }: Props) {
  return (
    <nav aria-label="Progress">
      <ol className="grid grid-cols-3 gap-4">
        {LABELS.map((label, at) => {
          const number = (at + 1) as Step;
          const current = number === step;
          return (
            <li key={label} className="min-w-0">
              <button
                type="button"
                aria-current={current ? "step" : undefined}
                disabled={!open[at] || current}
                onClick={() => onStep(number)}
                className={cn("press hit flex w-full min-w-0 flex-col gap-2 text-left text-base disabled:cursor-default", current ? "font-medium text-primary" : open[at] ? "text-secondary hover:text-primary" : "text-muted")}
              >
                <span aria-hidden className={cn("h-1 w-full rounded-full transition-colors", number <= step ? "bg-accent" : "bg-subtle")} />
                <span className="flex items-center gap-2">
                  {number < step ? <Icon as={Check} className="text-safe" /> : <span className="num text-muted">{number}</span>}
                  <span className="min-w-0 break-words">{label}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
