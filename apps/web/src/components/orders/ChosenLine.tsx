import { Button } from "@/components/ui/Button";
import type { OrderContext } from "@/hooks/useOrderContext";
import { problemOf } from "@/lib/labels";
import type { Chosen } from "@/lib/orders/filter";

interface Props {
  context: OrderContext;
  chosen: Chosen;
  matching: number;
  /** Of those, how many are older than the loaded list. */
  hidden: number;
  onClear: () => void;
}

/** What the charts have chosen, and the way to let it go. */
export function ChosenLine({ context, chosen, matching, hidden, onClear }: Props) {
  const { one, many } = context.words.noun;
  const what = chosen.problem ? ` of “${problemOf(context.words, chosen.problem).name}”` : "";
  return (
    <div role="status" className="flex flex-wrap items-center gap-2 text-dense text-secondary">
      <span>
        {matching} {matching === 1 ? one : many}
        {what} chosen{chosen.dots ? " in the chart" : ""}.{hidden > 0 ? ` ${hidden} of them ${hidden === 1 ? "is" : "are"} older than this list.` : ""}
      </span>
      <Button onClick={onClear}>Clear</Button>
    </div>
  );
}
