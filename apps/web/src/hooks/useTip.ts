import { useState, type FocusEvent, type PointerEvent } from "react";
import type { ColorKey } from "@/lib/charts";

export interface TipContent {
  label: string;
  rows: readonly { label?: string; value: string; color?: ColorKey }[];
}

export interface TipState extends TipContent {
  /** Pixels from the top left of the box the tooltip is in. */
  x: number;
  y: number;
}

/**
 * Hover and focus state of one chart's marks. Only which mark and where is kept: the mark writes its tooltip from the
 * data of this render, and takes it along when it leaves the data.
 */
export function useTip() {
  const [at, setAt] = useState<{ id: string; x: number; y: number; plot: Element } | null>(null);
  /** The mark that holds the chart's Tab stop, when there is only one. */
  const [current, setCurrent] = useState(0);
  const hide = () => setAt(null);
  const bind = (id: string) => {
    const show = (element: Element, clientX: number, clientY: number) => {
      const plot = element.closest("[data-plot]");
      if (!plot) return;
      const box = plot.getBoundingClientRect();
      setAt({ id, plot, x: clientX - box.left, y: clientY - box.top });
    };
    return {
      onPointerMove: (event: PointerEvent<Element>) => show(event.currentTarget, event.clientX, event.clientY),
      onPointerLeave: hide,
      onFocus: (event: FocusEvent<Element>) => {
        const mark = event.currentTarget.getBoundingClientRect();
        show(event.currentTarget, mark.left + mark.width / 2, mark.top + mark.height / 2);
      },
      onBlur: hide,
    };
  };
  return { at, bind, current, setCurrent };
}

export type Tips = ReturnType<typeof useTip>;
