import { Cpu, FileLock2, Files, PenLine, Receipt, Users } from "lucide-react";
import { Icon } from "@/components/ui/Icon";
import { Section } from "@/components/ui/Section";
import { HOW_STEPS } from "@/lib/own-ai/words";

const ICONS = { job: PenLine, examples: Files, price: Receipt, train: Cpu, exam: FileLock2, open: Users };

/** The path every AI of your own takes: a sequence, so a thin line joins the steps. */
export function HowItGoes() {
  return (
    <Section title="How it goes" line="Six steps from a job to an AI people can ask.">
      <ol className="flex flex-col md:grid md:grid-cols-3 md:gap-x-4 md:gap-y-6 xl:grid-cols-6">
        {HOW_STEPS.map((step, index) => (
          <li key={step.id} className="flex min-w-0 gap-3 md:flex-col md:gap-2">
            <span aria-hidden className="flex flex-col items-center gap-1 md:flex-row md:gap-2">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-strong text-accent-text">
                <Icon as={ICONS[step.id]} />
              </span>
              {index < HOW_STEPS.length - 1 ? <span className="grow border-l border-strong md:border-l-0 md:border-t" /> : null}
            </span>
            <span className="flex min-w-0 flex-col pb-4 md:pb-0">
              <span className="text-base font-medium">{step.name}</span>
              <span className="text-pretty text-dense text-secondary">{step.text}</span>
            </span>
          </li>
        ))}
      </ol>
    </Section>
  );
}
