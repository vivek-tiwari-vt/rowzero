"use client";

import { ChevronRight, Maximize2 } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { Disclosure } from "@/components/ui/Disclosure";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { useGrow } from "@/hooks/useGrow";
import { CHART_HEIGHT, type ChartWords, type LegendItem } from "@/lib/charts";
import { cn } from "@/lib/cn";
import { useExplainAll } from "@/state/explain";
import { ChartTable } from "./ChartTable";
import { Explanation } from "./Explanation";
import { Legend } from "./Legend";

export type ChartSize = "card" | "full";

/** The height a chart takes in the full-size view. */
export const FULL_HEIGHT = 420;

interface Props {
  words: ChartWords;
  children: (size: ChartSize) => ReactNode;
  legend?: readonly LegendItem[];
  controls?: ReactNode;
  /** The sentence saying what will fill an empty chart; null when there is something to draw. */
  empty?: string | null;
  /** The height of the chart this card holds, so an empty one is as tall as a full one. */
  height?: number;
}

/** The only way to put a chart on a screen (docs/03 5.1). */
export function ChartCard({ words, children, legend, controls, empty = null, height = CHART_HEIGHT.mid }: Props) {
  const [all] = useExplainAll();
  // A card's own choice holds until the page switch is flipped again.
  const [own, setOwn] = useState<boolean | null>(null);
  const [seen, setSeen] = useState(all);
  if (seen !== all) {
    setSeen(all);
    setOwn(null);
  }
  const full = useGrow<HTMLElement>();
  const id = useId();
  const open = own ?? all;

  return (
    <figure ref={full.ref} data-chart aria-label={words.finding} className="relative flex h-full min-w-0 flex-col gap-3 rounded-lg border bg-panel p-card shadow-tile">
      <div className="flex flex-col gap-1">
        <div className="flex items-start justify-between gap-2">
          <h3 className="min-w-0 break-words text-title font-semibold">{words.finding}</h3>
          {empty ? null : <Button className="chart-full -my-2 -mr-4 px-4 md:-mr-3 md:px-3" icon={Maximize2} aria-label="Open full size" onClick={() => full.show(true)} />}
        </div>
        <p className="text-pretty text-dense text-secondary">{words.shows}</p>
      </div>
      {controls}
      {empty ? (
        // The axes stand where the chart will, so nothing moves when it arrives.
        <div className="flex items-center justify-center border-b border-l border-strong px-4 text-center" style={{ height }}>
          <p className="text-dense text-muted">{empty}</p>
        </div>
      ) : (
        children("card")
      )}
      {legend && !empty ? <Legend items={legend} /> : null}
      <div className="mt-auto">
        <button type="button" className="hit inline-flex min-h-6 items-center gap-1 rounded-sm text-dense text-secondary hover:text-primary" aria-expanded={open} aria-controls={id} onClick={() => setOwn(!open)}>
          How to read this
          <Icon as={ChevronRight} className={cn("transition-transform", open && "rotate-90")} />
        </button>
        <Disclosure open={open} id={id}>
          <Explanation words={words} />
        </Disclosure>
        {empty ? null : <ChartTable table={words.table} caption={words.finding} isHidden />}
      </div>
      <Modal open={full.isOpen} onClose={() => full.show(false)} title={words.finding} isWide>
        {full.isOpen ? (
          <div data-grown={full.isGrown} className="flex flex-col gap-4">
            <p className="text-pretty text-dense text-secondary">{words.shows}</p>
            {children("full")}
            {legend ? <Legend items={legend} /> : null}
            <Explanation words={words} />
            <ChartTable table={words.table} caption={words.finding} />
          </div>
        ) : null}
      </Modal>
    </figure>
  );
}
