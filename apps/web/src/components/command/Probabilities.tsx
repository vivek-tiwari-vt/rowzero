import { Num } from "@/components/ui/Num";
import { ProgressBar } from "@/components/ui/ProgressBar";
import type { Decision } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { pct } from "@/lib/format";
import { Section } from "./Section";

export function Probabilities({ decision }: { decision: Decision }) {
  const entries = Object.entries(decision.class_probabilities).sort((a, b) => b[1] - a[1]);
  return (
    <Section title="Class probabilities">
      <ul className="grid items-center gap-x-3 gap-y-2" style={{ gridTemplateColumns: "fit-content(60%) minmax(0, 1fr) 32px" }}>
        {entries.map(([name, probability]) => (
          <li key={name} className="contents">
            <span className={cn("min-w-0 truncate whitespace-nowrap text-base", name === decision.predicted_class ? "font-medium text-primary" : "text-secondary")}>
              {name}
            </span>
            <ProgressBar value={probability} label={`Probability of ${name}`} />
            <Num className="text-right text-dense text-secondary">{pct(probability)}</Num>
          </li>
        ))}
      </ul>
    </Section>
  );
}
