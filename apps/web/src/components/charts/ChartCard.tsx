"use client";

import { Maximize2 } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { Disclosure } from "@/components/ui/Disclosure";
import { Modal } from "@/components/ui/Modal";
import type { ChartWords, LegendItem } from "@/lib/charts";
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
}

/** The only way to put a chart on a screen (docs/03 5.1). */
export function ChartCard({ words, children, legend, controls, empty = null }: Props) {
  const [all] = useExplainAll();
  // A card's own choice holds until the page switch is flipped again.
  const [own, setOwn] = useState<boolean | null>(null);
  const [seen, setSeen] = useState(all);
  if (seen !== all) {
    setSeen(all);
    setOwn(null);
  }
  const [full, setFull] = useState(false);
  const id = useId();
  const open = own ?? all;

  return (
    <figure aria-label={words.finding} className="relative flex min-w-0 flex-col gap-3 rounded-lg border bg-panel p-4">
      <div className="flex flex-col gap-1">
        <h3 className="break-words text-title font-medium">{words.finding}</h3>
        <p className="text-dense text-secondary">{words.shows}</p>
      </div>
      {controls}
      {empty ? (
        <div className="flex items-center justify-center border-y border-dashed px-4 text-center" style={{ height: 200 }}>
          <p className="text-dense text-muted">{empty}</p>
        </div>
      ) : (
        children("card")
      )}
      {legend && !empty ? <Legend items={legend} /> : null}
      {empty ? null : (
        <div className="mt-auto">
          <div className="flex items-center justify-between gap-2">
            <Button className="-ml-3" aria-expanded={open} aria-controls={id} onClick={() => setOwn(!open)}>
              Explain this chart
            </Button>
            <Button className="-mr-3" icon={Maximize2} aria-label="Open full size" onClick={() => setFull(true)} />
          </div>
          <Disclosure open={open} id={id}>
            <Explanation words={words} />
          </Disclosure>
          <ChartTable table={words.table} caption={words.finding} isHidden />
        </div>
      )}
      <Modal open={full} onClose={() => setFull(false)} title={words.finding} isWide>
        {full ? (
          <>
            <p className="text-dense text-secondary">{words.shows}</p>
            {children("full")}
            {legend ? <Legend items={legend} /> : null}
            <Explanation words={words} />
            <ChartTable table={words.table} caption={words.finding} />
          </>
        ) : null}
      </Modal>
    </figure>
  );
}
