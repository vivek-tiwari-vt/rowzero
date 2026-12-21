"use client";

import { useRef, useState, type FocusEvent, type PointerEvent } from "react";
import type { Tip } from "@/lib/chartData";

export interface TipState {
  x: number;
  y: number;
  /** Width of the chart box, so the tooltip can flip to the left near the right edge. */
  width: number;
  tip: Tip;
  key: string | number | null;
}

/** Hover and focus state for a chart box: attach `ref` to the positioned box and `bind(tip)` to each mark. */
export function useHoverTip() {
  const ref = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<TipState | null>(null);

  const bind = (tip: Tip, key: string | number | null = null) => {
    const move = (event: PointerEvent<HTMLElement>) => {
      const box = ref.current?.getBoundingClientRect();
      if (box) setState({ x: event.clientX - box.left, y: event.clientY - box.top, width: box.width, tip, key });
    };
    const focus = (event: FocusEvent<HTMLElement>) => {
      const box = ref.current?.getBoundingClientRect();
      const mark = event.currentTarget.getBoundingClientRect();
      if (box) setState({ x: mark.left - box.left + mark.width / 2, y: mark.top - box.top + mark.height / 2, width: box.width, tip, key });
    };
    return { onPointerEnter: move, onPointerMove: move, onPointerLeave: () => setState(null), onFocus: focus, onBlur: () => setState(null) };
  };

  return { ref, state, bind };
}
