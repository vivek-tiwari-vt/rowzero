import { Check } from "lucide-react";
import { Icon } from "@/components/ui/Icon";
import { useGuideMark } from "@/hooks/useGuideMark";
import { cn } from "@/lib/cn";

export type Step = 1 | 2 | 3;
const LABELS = ["Add data", "Review schema", "Anchors and policy"] as const;

interface Props {
  step: Step;
  /** Which steps the visitor may open: a step is open once the one before it is complete. */
  open: readonly boolean[];
  onStep: (step: Step) => void;
}

/** The three steps as one progress line: a rail per step that fills as the visitor gets there. Numbered, because they are a real sequence. */
export function Steps({ step, open, onStep }: Props) {
  const mark = useGuideMark<HTMLElement>("connect");
  return (
    <nav {...mark} aria-label="Progress">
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
                className={cn(
                  "press hit flex w-full min-w-0 flex-col gap-2 text-left text-base disabled:cursor-default",
                  current ? "font-medium text-primary" : open[at] ? "text-secondary hover:text-primary" : "text-muted",
                )}
              >
                <span aria-hidden className={cn("h-0.5 w-full rounded-full transition-colors", number <= step ? "bg-accent" : "bg-subtle")} />
                <span className="flex items-center gap-2 whitespace-nowrap">
                  {number < step ? <Icon as={Check} className="text-safe" /> : <span className="num text-muted">{number}</span>}
                  <span className="truncate">{label}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
