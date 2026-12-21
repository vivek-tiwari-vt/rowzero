import { cn } from "@/lib/cn";

export type Step = 1 | 2 | 3;
const LABELS = ["Add data", "Review schema", "Anchors and policy"] as const;

interface Props {
  step: Step;
  /** Which steps the visitor may open: a step is open once the one before it is complete. */
  open: readonly boolean[];
  onStep: (step: Step) => void;
}

/** The three steps as one quiet line. Numbered, because they are a real sequence. */
export function Steps({ step, open, onStep }: Props) {
  return (
    <nav aria-label="Progress">
      <ol className="flex flex-wrap items-center gap-6">
        {LABELS.map((label, at) => {
          const number = (at + 1) as Step;
          const current = number === step;
          return (
            <li key={label}>
              <button
                type="button"
                aria-current={current ? "step" : undefined}
                disabled={!open[at] || current}
                onClick={() => onStep(number)}
                className={cn(
                  "press hit inline-flex min-h-control items-center gap-2 text-base disabled:cursor-default",
                  current ? "font-medium text-primary" : open[at] ? "text-secondary hover:text-primary" : "text-muted",
                )}
              >
                <span className="num text-muted">{number}</span>
                {label}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
