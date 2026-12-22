import type { Ref } from "react";
import { readOne, type Reading } from "@/lib/stretch";
import type { Format, Series } from "@/lib/charts";
import { cn } from "@/lib/cn";
import { PIN } from "./MomentPins";
import { Swatch } from "./Swatch";

interface Props {
  ref: Ref<HTMLDivElement>;
  reading: Reading;
  series: readonly Series[];
  format: Format;
  isChosen: boolean;
  onClear: () => void;
}

/** What the chart, or the part of it that was dragged over, comes to. hooks/useStretch.ts writes every `[data-say]`. */
export function StretchReading({ ref, reading, series, format, isChosen, onClear }: Props) {
  return (
    <div ref={ref} className="reading num pb-2">
      <div className="min-w-0">
        <div className="flex min-h-6 items-center justify-between gap-2">
          <p data-say className="min-w-0 truncate text-dense font-medium" />
          <button type="button" onClick={onClear} className={cn("hit min-h-6 shrink-0 rounded-sm px-1 text-dense text-secondary hover:text-primary", !isChosen && "invisible")}>
            Show all
          </button>
        </div>
        <p data-say className="truncate text-micro text-muted" />
      </div>
      {series.length > 1 ? (
        <dl className="reading-lines">
          {series.map((entry) => (
            <div key={entry.id} className="flex min-w-0 items-center gap-2 text-dense">
              <Swatch color={entry.color} />
              <dt className="min-w-0 truncate text-secondary">{entry.label}</dt>
              <dd data-say className="ml-auto shrink-0 font-medium" />
            </div>
          ))}
        </dl>
      ) : (
        <dl className="reading-cells">
          {readOne([], [0, 0], reading, format).map((cell) => (
            <div key={cell.label} className="min-w-0">
              <dt className="truncate text-micro text-muted">{cell.label}</dt>
              <dd data-say className="truncate text-dense font-medium" />
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

/** The same room with nothing in it, for a card that is empty or waiting. `lines` as many as the chart will have. */
export function StretchRoom({ lines = 1, hasPins = false }: { lines?: number; hasPins?: boolean }) {
  const text = (key: number, size: string) => <p key={key} data-say className={size} />;
  return (
    <div aria-hidden className="trend">
      <div className="reading pb-2">
        <div>
          <div className="min-h-6" />
          {text(0, "text-micro")}
        </div>
        {lines > 1 ? (
          <div className="reading-lines">{Array.from({ length: lines }, (_, index) => text(index, "text-dense"))}</div>
        ) : (
          <div>
            {text(0, "text-micro")}
            {text(1, "text-dense")}
          </div>
        )}
      </div>
      {hasPins ? <div style={{ height: PIN }} /> : null}
    </div>
  );
}
