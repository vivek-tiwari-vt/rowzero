import { useRef, useState, type FocusEvent, type PointerEvent } from "react";
import { useSpringTo } from "@/hooks/useSpringTo";
import type { ColorKey } from "@/lib/charts";
import { beside, type Side } from "@/lib/pointer";

export interface TipContent {
  label: string;
  /** A row with `isNote` says something in words and is set quieter than the figures. */
  rows: readonly { label?: string; value: string; color?: ColorKey; isNote?: boolean }[];
}

/** After one tooltip has gone, the next still glides from its place for this long. */
const STILL_WARM = 200;

/** Where a tooltip belongs, in px from the top left of the box it is in: beside `x`, `gap` away. */
interface Spot {
  x: number;
  y: number;
  gap: number;
  /** The top is `y` itself. */
  isPinned?: boolean;
}

/**
 * Hover and focus state of one chart's marks. React keeps only which mark: the mark writes its tooltip from the data of
 * this render, and takes it along when it leaves the data. The place goes to springs, so a move renders nothing.
 */
export function useTip() {
  const [at, setAt] = useState<{ id: string; plot: Element; isLeaving?: boolean } | null>(null);
  /** The mark that holds the chart's Tab stop, when there is only one. */
  const [current, setCurrent] = useState(0);
  const left = useSpringTo();
  const top = useSpringTo();
  const tip = useRef({ node: null as HTMLElement | null, goneAt: -Infinity, spot: { x: 0, y: 0, gap: 12 } as Spot, across: "after" as Side, down: "after" as Side });

  /** The ref of the tooltip's inner, plain element: every commit places it again, and so does every move. */
  const place = (node: HTMLElement | null) => {
    const shell = node?.parentElement;
    const box = shell?.offsetParent;
    if (!node || !shell || !(box instanceof HTMLElement)) return;
    const own = tip.current;
    const isCold = own.node !== node && performance.now() - own.goneAt > STILL_WARM;
    const { x, y, gap, isPinned } = own.spot;
    const across = beside(x, shell.offsetWidth, box.clientWidth, gap, isCold ? "after" : own.across);
    const down = isPinned ? { side: own.down, start: y } : beside(y, shell.offsetHeight, box.clientHeight, gap, isCold ? "after" : own.down);
    Object.assign(own, { node, across: across.side, down: down.side });
    if (isCold) node.dataset.tipIn = "";
    left.go(across.start, isCold);
    top.go(down.start, isCold);
    return () => {
      own.goneAt = performance.now();
    };
  };

  const show = (id: string, plot: Element, spot: Spot) => {
    tip.current.spot = spot;
    if (at?.id === id && !at.isLeaving) place(tip.current.node);
    else setAt({ id, plot });
  };
  const hide = () => setAt((now) => now && { ...now, isLeaving: true });
  /** For the tooltip that has finished leaving. */
  const gone = () => setAt((now) => (now?.isLeaving ? null : now));
  const bind = (id: string) => {
    const point = (element: Element, clientX: number, clientY: number) => {
      const plot = element.closest("[data-plot]");
      if (!plot) return;
      const box = plot.getBoundingClientRect();
      show(id, plot, { x: clientX - box.left, y: clientY - box.top, gap: 12 });
    };
    return {
      onPointerMove: (event: PointerEvent<Element>) => point(event.currentTarget, event.clientX, event.clientY),
      onPointerLeave: hide,
      onFocus: (event: FocusEvent<Element>) => {
        // A mouse press focuses too: the tooltip must not go to the mark's middle and back.
        if (at?.id === id && !at.isLeaving && !event.currentTarget.matches(":focus-visible")) return;
        const mark = event.currentTarget.getBoundingClientRect();
        point(event.currentTarget, mark.left + mark.width / 2, mark.top + mark.height / 2);
      },
      onBlur: hide,
    };
  };
  return { at, bind, show, hide, gone, place, x: left.value, y: top.value, current, setCurrent };
}

export type Tips = ReturnType<typeof useTip>;
