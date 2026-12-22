import { Block } from "@/components/charts/StepPath";
import { cn } from "@/lib/cn";
import { block } from "@/lib/layout/path";

type Box = Parameters<typeof block>;

/** A gear: eight teeth around a hub, the far ones drawn first. */
const GEAR: Box[] = [
  ...Array.from({ length: 8 }, (_, index): Box => {
    const angle = (index * Math.PI) / 4;
    return [Math.round(Math.cos(angle) * 22) - 5, Math.round(Math.sin(angle) * 22) - 5, 10, 10, 10, 10];
  }),
  [-15, -15, 12, 30, 30, 12],
  [-6, -6, 18, 12, 12, 6],
].sort((a, b) => a[0] + a[1] + a[3] / 2 + a[4] / 2 - (b[0] + b[1] + b[3] / 2 + b[4] / 2)) as Box[];

/** What each business handles, in the blocks of the path. Each is drawn back to front. */
const SHAPES: Record<string, Box[]> = {
  // A parcel and a card.
  fintech_checkout: [[-30, -18, 26, 30, 28, 26], [2, 4, 4, 30, 20, 4]],
  // A container, its doors at the near end.
  supply_chain_tariff: [[-30, -13, 28, 44, 26, 28], [14, -13, 28, 6, 26, 28], [22, -13, 28, 6, 26, 28]],
  // A bed: head, mattress, pillow.
  clinical_readmission: [[-34, -16, 30, 6, 32, 30], [-28, -16, 14, 60, 32, 10], [-24, -10, 20, 14, 20, 6], [30, -16, 20, 4, 32, 20]],
  // A screen on its foot.
  saas_churn_guard: [[-10, -12, 4, 20, 24, 4], [-4, -4, 14, 8, 8, 10], [-4, -26, 46, 7, 52, 34]],
  // A rack of four machines.
  nebius_gpu_finops: [8, 19, 30, 41].map((z): Box => [-17, -15, z, 34, 30, 8]),
  cnc_yield_guard: GEAR,
};

export function Drawing({ slug, className }: { slug: string; className?: string }) {
  return (
    <svg viewBox="-44 -62 88 92" width={80} height={84} aria-hidden className={cn("is-on shrink-0", className)}>
      {(SHAPES[slug] ?? []).map((box, index) => (
        <Block key={index} faces={block(...box)} />
      ))}
    </svg>
  );
}
