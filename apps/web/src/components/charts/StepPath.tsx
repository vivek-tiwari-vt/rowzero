"use client";

import type { CSSProperties } from "react";
import { useDrawOnce } from "@/hooks/useDrawOnce";
import { cn } from "@/lib/cn";
import { block } from "@/lib/layout/path";

export interface PathStep {
  id: string;
  label: string;
  hint: string;
}

interface Props {
  steps: readonly PathStep[];
  /** The step that is happening, lit; null when none is. */
  current?: number | null;
  /** Where orders really travel now: on every link, or on the link that leaves this step. */
  moving?: "all" | number | null;
}

type Faces = ReturnType<typeof block>;
const HEIGHT = 100;
const MIDDLE = 42;
const PLATFORM = block(-36, -36, 0, 72, 72, 18);
const ORDER = block(-9, -6, 5, 18, 12, 5);
const PARCEL = [block(-18, -14, 13, 36, 28, 13)];
const BARS = [block(-22, -6, 9, 12, 12, 9), block(-6, -6, 21, 12, 12, 21), block(10, -6, 14, 12, 12, 14)];
const STACK = [4, 10, 16].map((z) => block(-16, -13, z, 32, 26, 4));

const Block = ({ faces }: { faces: Faces }) => (
  <>
    <polygon points={faces.left} className="face-left" />
    <polygon points={faces.right} className="face-right" />
    <polygon points={faces.top} className="face-top" />
  </>
);
const blocks = (all: readonly Faces[]) => all.map((faces, index) => <Block key={index} faces={faces} />);
/** What stands on each platform, in the order of the five steps. */
const GLYPHS = [
  blocks(PARCEL),
  <g key="scan" className="face-line" strokeWidth={2}><ellipse cy={-3} rx={24} ry={14} /><ellipse cy={-3} rx={12} ry={7} /></g>,
  blocks(BARS),
  <path key="check" d="M-14 -4L-2 7L20 -13" className="face-line" strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />,
  blocks(STACK),
];

function Picture({ cell, count, current, moving, className }: { cell: number; count: number; current: number | null; moving: Props["moving"]; className: string }) {
  const x = (index: number) => cell * (index + 0.5);
  const links = Array.from({ length: count - 1 }, (_, index) => index).filter((index) => moving === "all" || moving === index);
  return (
    <svg viewBox={`0 0 ${cell * count} ${HEIGHT}`} width="100%" aria-hidden className={cn("draw-x", className)}>
      <path d={`M${x(0)} ${MIDDLE + 8.5}H${x(count - 1)}`} className="face-link" strokeWidth={9} />
      {links.map((index) => (
        <g key={index} transform={`translate(${x(index)} ${MIDDLE + 4})`}>
          <g className="carry is-on" style={{ "--link": `${cell}px` } as CSSProperties}>
            <Block faces={ORDER} />
          </g>
        </g>
      ))}
      {Array.from({ length: count }, (_, index) => (
        <g key={index} transform={`translate(${x(index)} ${MIDDLE})`} className={index === current ? "is-on" : undefined}>
          <Block faces={PLATFORM} />
          {GLYPHS[index % GLYPHS.length]}
        </g>
      ))}
    </svg>
  );
}

/** The steps as platforms at a fixed angle, joined by a band that orders travel along (docs/03 5.4). The list says it in words. */
export function StepPath({ steps, current = null, moving = null }: Props) {
  const { ref, draw, delay, onAnimationEnd } = useDrawOnce();
  const picture = { count: steps.length, current, moving };
  return (
    <div ref={ref} data-draw={draw} style={{ "--draw-delay": `${delay}ms` } as CSSProperties} onAnimationEnd={onAnimationEnd} className="flex flex-col gap-4">
      <Picture {...picture} cell={205} className="hidden md:block" />
      <Picture {...picture} cell={150} className="md:hidden" />
      <ol className="flex flex-col gap-3 md:grid md:auto-cols-fr md:grid-flow-col md:gap-4">
        {steps.map((step, index) => (
          <li key={step.id} aria-current={index === current ? "step" : undefined} className="flex min-w-0 flex-col md:items-center md:text-center">
            <span className={cn("font-medium", index === current ? "text-accent-text" : "text-primary")}>{step.label}</span>
            <span className="text-dense text-secondary">{step.hint}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
