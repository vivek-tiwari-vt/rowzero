import type { Tips } from "@/hooks/useTip";
import { CHAR } from "@/lib/charts";
import { utcTime } from "@/lib/layout/lanes";
import { nameSides, pins, type PlacedMoment } from "@/lib/layout/moments";
import { clampCenter } from "@/lib/scale";
import { Mark } from "./Mark";

/** The room above the plot for the pins, and the side of one pin's target. */
export const PIN = 24;
/** How many a tooltip lists; the table has them all. */
const LISTED = 4;

interface Props {
  placed: readonly PlacedMoment[];
  x: (index: number) => number;
  width: number;
  /** From the top of the plot's box to its baseline. */
  depth: number;
  tips: Tips;
}

/** Things that happened, each a pin above the plot with a hairline down to the moment it changed something. */
export function MomentPins({ placed, x, width, depth, tips }: Props) {
  const found = pins(placed, (index) => clampCenter(x(index), PIN, 0, width), PIN);
  const names = found.map(({ held }) => (held.length === 1 ? held[0].moment.name : `${held.length} changes`));
  const sides = nameSides(found.map((pin) => pin.x), names.map((name) => name.length * CHAR.micro), 0, width);
  return found.map((pin, index) => {
    const rows = pin.held.slice(-LISTED).map(({ moment }) => ({ label: moment.text, value: utcTime(moment.at) }));
    const more = pin.held.length - rows.length;
    return (
      <div key={pin.held[0].moment.id} className="draw-end absolute" style={{ left: pin.x, top: -PIN }}>
        <span aria-hidden className="pointer-events-none absolute border-l border-strong" style={{ top: PIN / 2, height: PIN / 2 + depth }} />
        <Mark
          index={index}
          count={found.length}
          content={{ label: names[index], rows: more ? [...rows, { value: `${more} earlier, in the table` }] : rows }}
          tips={tips}
          className="absolute flex size-6 -translate-x-1/2 items-center justify-center rounded-full"
        >
          <span aria-hidden className="size-2 rounded-full border-2 border-accent-text bg-panel" />
        </Mark>
        {sides[index] ? (
          <span aria-hidden className="absolute whitespace-nowrap text-micro text-secondary" style={{ top: 4, ...(sides[index] === "right" ? { left: 12 } : { right: 12 }) }}>
            {names[index]}
          </span>
        ) : null}
      </div>
    );
  });
}
