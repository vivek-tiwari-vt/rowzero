import { Card } from "@/components/ui/Card";
import { Tick } from "@/components/ui/Tick";
import { useEstimate } from "@/hooks/useOwnAi";
import type { TrainChoices } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { wayPrice } from "@/lib/own-ai/cost";
import { WAYS, type Way } from "@/lib/own-ai/words";

interface Props {
  way: Way;
  ownId: string;
  choices: TrainChoices;
  /** Changes when the examples do. */
  signal: string;
  /** Why it cannot be chosen; null when it can. */
  why: string | null;
  onToggle: (isOn: boolean) => void;
}

/** One way to build it, as a choice: the whole card ticks its box. */
export function WayCard({ way, ownId, choices, signal, why, onToggle }: Props) {
  const checked = choices.ways.includes(way);
  const base = choices.base ?? null;
  // Asked also while it cannot be chosen: the price needs no key, only the run does.
  const asks = way !== "simple" && (way !== "trained" || base !== null);
  const { estimate, isStale, error } = useEstimate(ownId, asks ? { ways: [way], base: way === "trained" ? base : null, rounds: choices.rounds, written_examples: 0, gpu: way === "trained" ? choices.gpu : null } : null, signal);
  return (
    <Card className={cn("relative h-full gap-2", checked && "border-accent bg-accent-soft")}>
      <label className={cn("flex items-center gap-2 text-base font-semibold after:absolute after:inset-0", why === null ? "cursor-pointer" : "cursor-not-allowed")}>
        <input type="checkbox" className="peer sr-only" checked={checked} disabled={why !== null} onChange={(event) => onToggle(event.target.checked)} />
        <Tick checked={checked} disabled={why !== null} />
        {WAYS[way].name}
      </label>
      <p className="text-dense text-secondary">{why ?? WAYS[way].does}</p>
      <p className="text-micro text-secondary">{WAYS[way].real}</p>
      <p className="num mt-auto pt-2 text-base font-medium">{way === "simple" && choices.written_examples > 0 ? "Extra examples priced below" : wayPrice(way, isStale ? null : estimate, base, error !== null)}</p>
    </Card>
  );
}
