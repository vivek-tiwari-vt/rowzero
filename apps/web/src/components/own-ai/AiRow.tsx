import { ButtonLink } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import type { Loaded } from "@/hooks/useOwnAi";
import { spentMoney } from "@/lib/own-ai/cost";
import { shownModel, stateOf } from "@/lib/own-ai/state";
import { WAYS } from "@/lib/own-ai/words";

/** One AI in the list: what it does, how it did in its exam, and where it stands. */
export function AiRow({ own, run, href, hasKey }: Loaded & { href: string; hasKey: boolean | null }) {
  const state = stateOf(own, run, hasKey);
  const model = shownModel(own, run);
  const training = state.key === "training" || state.key === "asking" ? run?.steps.find((step) => step.name === "train_on_gpu")?.facts : null;
  const { minutes, spent_usd: spent } = (training ?? {}) as { minutes?: number; spent_usd?: number };
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b py-4 last:border-b-0">
      <div className="flex min-w-0 flex-1 basis-full flex-col items-start gap-1 sm:basis-1/2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="min-w-0 break-words text-base font-semibold">{own.name}</h3>
          <Chip tone={state.tone} className={state.tone === "muted" ? "bg-subtle text-secondary" : undefined}>{state.label}</Chip>
        </div>
        <p className="line-clamp-2 break-words text-base text-secondary" title={own.goal}>
          {own.goal}
        </p>
        <p className="num text-dense">
          {model?.exam ? (
            <>
              Exam: <span className="font-semibold">{Math.round(model.exam.after)} out of 100</span>, between {Math.round(model.exam.low)} and {Math.round(model.exam.high)}, by {WAYS[model.way].name.toLowerCase()}.
            </>
          ) : (
            "No exam result yet."
          )}
        </p>
        {minutes !== undefined && spent !== undefined ? (
          <p className="num text-dense">
            {Math.round(minutes)} min on the machine, {spentMoney(spent)} so far.
          </p>
        ) : null}
        <p className="text-dense text-secondary">{state.sentence}</p>
      </div>
      <ButtonLink href={href}>Open {own.is_ready_made ? "it" : "and go on"}</ButtonLink>
    </li>
  );
}
