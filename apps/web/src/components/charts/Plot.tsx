"use client";

import type { CSSProperties, ReactNode } from "react";
import { useDrawOnce } from "@/hooks/useDrawOnce";
import { useSize } from "@/hooks/useSize";
import { useTip, type Tips } from "@/hooks/useTip";

interface Props {
  /** Reserved before anything is measured, so nothing jumps. HTML charts leave it out. */
  height?: number;
  /** `width` is 0 until measured: SVG charts draw nothing until then. */
  children: (width: number, tips: Tips) => ReactNode;
}

/** The box every chart draws in: measured, drawn once when first seen, sharing one tooltip state. */
export function Plot({ height, children }: Props) {
  const { ref: sizeRef, width } = useSize();
  const { ref: drawRef, draw, delay, onAnimationEnd } = useDrawOnce();
  const tips = useTip();
  return (
    <div
      ref={drawRef}
      data-draw={draw}
      data-plot
      data-marks
      className="num relative w-full min-w-0"
      style={{ height, "--draw-delay": `${delay}ms` } as CSSProperties}
      onAnimationEnd={onAnimationEnd}
    >
      <div ref={sizeRef} className="h-full">
        {children(width, tips)}
      </div>
    </div>
  );
}
