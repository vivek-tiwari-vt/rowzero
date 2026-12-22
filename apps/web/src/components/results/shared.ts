import type { OrderContext } from "@/hooks/useOrderContext";
import type { Insights } from "@/lib/api/types";
import { utcStamp } from "@/lib/format";
import type { PlacedMoment } from "@/lib/layout/moments";
import type { Filter, Shown } from "@/lib/findings/results";

/** What every chart of Results is given. */
export interface ResultsData {
  context: OrderContext;
  /** Null while the figures are on their way. */
  insights: Insights | null;
  failed: boolean;
  /** The orders of the chosen range that pass the filter. */
  shown: Shown;
  /** What the person chose by picking marks. */
  filter: Filter;
  /** Adds to the choice; a part given as undefined is let go. */
  onFilter: (picked: Filter) => void;
  /** The same orders with these parts of the filter left off: a chart keeps showing all the choices it offers. */
  without: (...own: (keyof Filter)[]) => Shown;
}

export const emptyText = (data: ResultsData, filled: boolean, sentence: string): string | null =>
  !data.insights ? (data.failed ? "The figures could not be loaded." : null) : filled ? null : sentence;

/** A table has no pins, so each thing that happened says when. */
export const stamped = (placed: readonly PlacedMoment[]): PlacedMoment[] =>
  placed.map((one) => ({ ...one, moment: { ...one.moment, text: `${utcStamp(new Date(one.moment.at).toISOString())}: ${one.moment.text}` } }));
