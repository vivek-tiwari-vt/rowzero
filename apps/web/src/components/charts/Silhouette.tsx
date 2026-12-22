import { RING } from "@/lib/charts";
import { cn } from "@/lib/cn";
import { bandPath } from "@/lib/paths";

export interface Waiting {
  kind: "line" | "bars" | "rows" | "cells" | "ring" | "figure";
  rows?: number;
  columns?: number;
}

/** A fixed list, the same on server and browser; it neither rises nor falls, so nobody reads a trend into it. */
const SHARES = [0.5, 0.62, 0.44, 0.7, 0.56, 0.64, 0.48, 0.6];
const share = (index: number) => SHARES[index % SHARES.length];
const percent = (value: number) => `${value * 100}%`;
const each = <T,>(count: number, draw: (index: number) => T) => Array.from({ length: count }, (_, index) => draw(index));

const top = SHARES.map((value, index) => ({ x: (index * 100) / (SHARES.length - 1), y: 100 - value * 100 }));
const AREA = bandPath(top, top.map(({ x }) => ({ x, y: 100 })));

const area = (
  <svg viewBox="0 0 100 100" preserveAspectRatio="none" width="100%" height="100%">
    <path d={AREA} fill="var(--bg-subtle)" />
  </svg>
);

function shape({ kind, rows = 4, columns = 6 }: Waiting) {
  if (kind === "line") return <div className="h-full border-b border-l border-strong">{area}</div>;
  if (kind === "bars") {
    return (
      <div className="flex h-full items-end border-b border-l border-strong">
        {each(12, (index) => (
          <span key={index} className="flex flex-1 justify-center" style={{ height: percent(share(index)) }}>
            <span className="h-full rounded-t-sm bg-subtle" style={{ width: "70%" }} />
          </span>
        ))}
      </div>
    );
  }
  if (kind === "rows") {
    return (
      <div className="flex h-full flex-col justify-around">
        {each(rows, (index) => (
          <span key={index} className="flex gap-3">
            <span className="rounded-sm bg-subtle" style={{ width: "30%", height: 12 }} />
            <span className="rounded-sm bg-subtle" style={{ width: percent(share(index)), height: 12 }} />
          </span>
        ))}
      </div>
    );
  }
  if (kind === "cells") {
    return (
      <div className="grid h-full gap-0.5" style={{ gridTemplateColumns: `repeat(${columns}, 1fr)`, gridTemplateRows: `repeat(${rows}, 1fr)` }}>
        {each(rows * columns, (index) => (
          <span key={index} className="rounded-sm bg-subtle" />
        ))}
      </div>
    );
  }
  if (kind === "ring") {
    return (
      <div className="flex h-full items-center gap-6">
        <span className="aspect-square h-full rounded-full" style={{ maxHeight: RING.max, border: `${RING.thick}px solid var(--bg-subtle)` }} />
        <span className="flex flex-1 flex-col gap-3">
          {each(3, (index) => (
            <span key={index} className="rounded-sm bg-subtle" style={{ width: percent(share(index)), height: 12 }} />
          ))}
        </span>
      </div>
    );
  }
  return (
    <div className="flex h-full flex-col justify-between gap-2">
      <span className="h-8 rounded-sm bg-subtle" style={{ width: "40%" }} />
      <div style={{ height: 40 }}>{area}</div>
    </div>
  );
}

/** The still outline of the chart that will come, over its box. */
export function Silhouette({ className, onAnimationEnd, ...waiting }: Waiting & { className: string; onAnimationEnd: () => void }) {
  return (
    <div aria-hidden className={cn("pointer-events-none absolute inset-0", className)} onAnimationEnd={onAnimationEnd}>
      {shape(waiting)}
    </div>
  );
}
