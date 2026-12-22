import type { TipState } from "@/hooks/useTip";
import { placeTip } from "@/lib/scale";
import { Swatch } from "./Swatch";

/** How long after one tooltip went the next still glides from its place. */
const STILL_WARM = 200;

/** Beside the pointer, or the focused mark, and never outside the chart. */
export function Tooltip({ tip }: { tip: TipState }) {
  return (
    <div
      // Placed after measuring itself, so it can flip and clamp. Each mark has its own, so the box remembers where the
      // last one stood: the next starts there and glides, and only the first one fades in.
      ref={(node) => {
        const box = node?.offsetParent;
        if (!node || !(box instanceof HTMLElement)) return;
        const { left, top } = placeTip(tip, { width: node.offsetWidth, height: node.offsetHeight }, { width: box.clientWidth, height: box.clientHeight });
        const move = (x: string | number, y: string | number) => {
          node.style.left = `${x}px`;
          node.style.top = `${y}px`;
        };
        if (!node.dataset.placed) {
          const [x, y, when] = (box.dataset.tip ?? "").split(" ");
          const isWarm = performance.now() - Number(when) < STILL_WARM;
          move(isWarm ? x : left, isWarm ? y : top);
          if (!isWarm) node.dataset.tipIn = "";
          node.getBoundingClientRect();
          // Data attributes, which a new className from React leaves alone.
          node.dataset.tipGlide = "";
          node.dataset.placed = "true";
        }
        move(left, top);
        return () => {
          box.dataset.tip = `${left} ${top} ${performance.now()}`;
        };
      }}
      onAnimationEnd={(event) => {
        // Or coming back from "leaving" would fade in a second time.
        delete event.currentTarget.dataset.tipIn;
        if (event.animationName === "tip-out") tip.onGone?.();
      }}
      className={`pointer-events-none absolute left-0 top-0 z-50 flex w-max max-w-full flex-col gap-1 rounded-md bg-elevated p-2 shadow-float${tip.isLeaving ? " tip-out" : ""}`}
    >
      <p className="text-micro text-muted">{tip.label}</p>
      {tip.rows.map((row, index) => (
        <p key={index} className="flex items-center gap-2 text-dense text-secondary">
          {row.color ? <Swatch color={row.color} /> : null}
          {row.label}
          <span className={row.isNote ? "" : "num ml-auto pl-3 text-right text-base font-medium text-primary"}>{row.value}</span>
        </p>
      ))}
    </div>
  );
}
