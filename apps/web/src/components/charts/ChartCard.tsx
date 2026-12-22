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
import { Silhouette, type Waiting } from "./Silhouette";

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
  /** The data is on its way: the kind of chart that will come. The card keeps its place; `words.finding` is "". */
  waiting?: Waiting | null;
  /** The height of the chart this card holds, so an empty or waiting one is as tall as a full one. A trend's own
   * legend row is under its plot and has to be counted in. */
  height?: number;
  /** What the chart keeps above its plot, so an empty or waiting card is as tall as a full one. */
  room?: ReactNode;
  /** The chart takes the height the card has left over beside a taller one. */
  fills?: boolean;
}

/** The only way to put a chart on a screen (docs/03 5.1). */
export function ChartCard({ words, children, legend, controls, empty = null, waiting = null, height = CHART_HEIGHT.mid, room, fills }: Props) {
  const [all] = useExplainAll();
  // A card's own choice holds until the page switch is flipped again.
  const [own, setOwn] = useState<boolean | null>(null);
  const [seen, setSeen] = useState(all);
  if (seen !== all) {
    setSeen(all);
    setOwn(null);
  }
  // The outline that has really been seen, kept while it fades.
  const [seenOutline, setSeenOutline] = useState<Waiting | null>(null);
  const outline = waiting ?? seenOutline;
  const isBare = empty !== null || waiting !== null;
  // What is known before the data holds its place unseen, so nothing jumps when the data comes.
  const unseen = waiting && "invisible";
  const full = useGrow<HTMLElement>();
  const id = useId();
  const open = own ?? all;

  return (
    <figure ref={full.ref} data-chart aria-label={words.finding || words.shows} aria-busy={waiting ? true : undefined} className="relative flex h-full min-w-0 flex-col gap-3 rounded-lg border bg-panel p-card shadow-tile">
      <div className="flex flex-col gap-1">
        <div className="flex items-start justify-between gap-2">
          <h3 className={cn("min-w-0 break-words text-title font-semibold", waiting && "flex-1")}>
            {waiting ? (
              <>
                <span className="sr-only">Loading</span>
                <span aria-hidden className="wait-in inline-block w-3/4 rounded-sm bg-subtle">
                  &nbsp;
                </span>
              </>
            ) : (
              words.finding
            )}
          </h3>
          {empty !== null ? null : <Button className={cn("chart-full -my-2 -mr-4 px-4 md:-mr-3 md:px-3", unseen)} icon={Maximize2} aria-label="Open full size" onClick={() => full.show(true)} />}
        </div>
        <p className="text-pretty text-dense text-secondary">{words.shows}</p>
      </div>
      {controls}
      <div className={cn("relative flex flex-col gap-3", fills && "grow")} style={waiting && !room ? { height } : undefined}>
        {isBare ? room : null}
        {waiting && room ? <div style={{ height }} /> : null}
        {waiting ? null : empty ? (
          // The axes stand where the chart will, so nothing moves when it arrives.
          <div className="flex items-center justify-center border-b border-l border-strong px-4 text-center" style={{ height }}>
            <p className="text-dense text-muted">{empty}</p>
          </div>
        ) : (
          children("card")
        )}
        {outline ? <Silhouette {...outline} className={waiting ? "wait-in" : "wait-out"} onAnimationEnd={() => setSeenOutline(waiting)} /> : null}
      </div>
      {legend && empty === null ? (
        <div className={unseen || undefined}>
          <Legend items={legend} />
        </div>
      ) : null}
      <div className="mt-auto">
        <button type="button" className="hit inline-flex min-h-6 items-center gap-1 rounded-sm text-dense text-secondary hover:text-primary" aria-expanded={open} aria-controls={id} onClick={() => setOwn(!open)}>
          How to read this
          <Icon as={ChevronRight} className={cn("transition-transform", open && "rotate-90")} />
        </button>
        <Disclosure open={open} id={id}>
          <Explanation words={words} />
        </Disclosure>
        {isBare ? null : <ChartTable table={words.table} caption={words.finding} isHidden />}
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
