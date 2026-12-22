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
  /** For the navy ground: stations up to `reached` are lit, the current one is raised and the order stands on it. */
  onRail?: boolean;
  /** The furthest station passed; the current one when left out. */
  reached?: number;
  /** Only the drawing, or only the list in words, where something has to stand between them. */
  show?: "both" | "picture" | "words";
  /** A phone shows the steps as numbers in one row; their names are still read out. */
  slim?: boolean;
  /** Makes the name of every passed step a button. */
  onPick?: (index: number) => void;
  /** A station that is not there, for a page that is not there. */
  missing?: number;
  /** Which order the block is: another one starts where it stands, and does not slide back. */
  orderKey?: string;
}

type Faces = ReturnType<typeof block>;
const HEIGHT = 100;
const MIDDLE = 42;
const PLATFORM = block(-36, -36, 0, 72, 72, 18);
const ORDER = block(-9, -6, 5, 18, 12, 5);
const PARCEL = [block(-18, -14, 13, 36, 28, 13)];
const BARS = [block(-22, -6, 9, 12, 12, 9), block(-6, -6, 21, 12, 12, 21), block(10, -6, 14, 12, 12, 14)];
const STACK = [4, 10, 16].map((z) => block(-16, -13, z, 32, 26, 4));

export const Block = ({ faces }: { faces: Faces }) => (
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

interface PictureProps extends Pick<Props, "moving" | "onRail" | "missing" | "orderKey"> {
  cell: number;
  count: number;
  current: number | null;
  reached: number;
  className: string;
}

function Picture({ cell, count, current, reached, moving, onRail, missing, orderKey, className }: PictureProps) {
  const x = (index: number) => cell * (index + 0.5);
  const links = Array.from({ length: count - 1 }, (_, index) => index).filter((index) => moving === "all" || moving === index);
  // On the navy ground there is room above for the raised station and the order that stands on it.
  const top = onRail ? -22 : 0;
  return (
    <svg viewBox={`0 ${top} ${cell * count} ${HEIGHT - top}`} width="100%" aria-hidden data-drawing className={cn("draw-x", onRail && "on-rail", className)}>
      <path d={`M${x(0)} ${MIDDLE + 8.5}H${x(count - 1)}`} className="face-link" strokeWidth={9} strokeDasharray={missing === undefined ? undefined : `${cell * (missing - 0.6)} ${cell * 1.2} ${cell * count}`} />
      {links.map((index) => (
        <g key={index} transform={`translate(${x(index)} ${MIDDLE + 4})`}>
          <g className="carry is-on" style={{ "--link": `${cell}px` } as CSSProperties}>
            <Block faces={ORDER} />
          </g>
        </g>
      ))}
      {Array.from({ length: count }, (_, index) =>
        index === missing ? null : (
          <g key={index} transform={`translate(${x(index)} ${MIDDLE})`}>
            <g className={cn("glide", index === current ? "is-on" : onRail && index <= reached && "is-past")} style={onRail && index === current ? { transform: "translateY(-6px)" } : undefined}>
              <Block faces={PLATFORM} />
              <g className="glyph">{GLYPHS[index % GLYPHS.length]}</g>
            </g>
          </g>
        ),
      )}
      {onRail && current !== null && current < count ? (
        <g key={orderKey} className="glide the-order" style={{ transform: `translate(${x(current)}px, ${MIDDLE - 40}px) scale(1.5)` }}>
          <Block faces={ORDER} />
        </g>
      ) : null}
    </svg>
  );
}

/** The steps as platforms at a fixed angle, joined by a band that orders travel along (docs/03 5.4). The list says it in words. */
export function StepPath({ steps, current = null, moving = null, onRail = false, reached, show = "both", slim = false, onPick, missing, orderKey }: Props) {
  const { ref, draw, delay, onAnimationEnd } = useDrawOnce();
  const passed = reached ?? current ?? -1;
  const picture = { count: steps.length, current, reached: passed, moving, onRail, missing, orderKey };
  const [strong, quiet] = onRail ? ["text-rail-text", "text-rail-quiet"] : ["text-primary", "text-secondary"];
  return (
    <div ref={ref} data-draw={draw} style={{ "--draw-delay": `${delay}ms` } as CSSProperties} onAnimationEnd={onAnimationEnd} className={cn("flex flex-col", slim ? "gap-1 md:gap-2" : "gap-4")}>
      {show === "words" ? null : (
        <>
          <Picture {...picture} cell={onRail ? 172 : 205} className="hidden md:block" />
          <Picture {...picture} cell={150} className="md:hidden" />
        </>
      )}
      {show === "picture" ? null : (
        <ol className={cn("md:grid md:auto-cols-fr md:grid-flow-col md:gap-4", slim ? "grid grid-cols-5 gap-1" : "flex flex-col gap-3")}>
          {steps.map((step, index) => {
            const words = (
              <>
                {slim ? <span aria-hidden className={cn("md:hidden", index === current ? "font-semibold" : "")}>{index + 1}</span> : null}
                <span className={cn("font-medium", index === current ? (onRail ? "text-rail-text" : "text-accent-text") : onRail && index > passed ? quiet : strong, slim && "sr-only md:not-sr-only")}>{step.label}</span>
                <span className={cn("text-dense", quiet, slim && "hidden md:block")}>{step.hint}</span>
              </>
            );
            const column = cn("flex min-w-0 flex-col md:items-center md:text-center", slim && "items-center", slim && index === current && "rounded-md bg-rail-raised md:bg-transparent", slim && quiet, slim && index === current && strong);
            return (
              <li key={step.id} aria-current={index === current ? "step" : undefined} className={column}>
                {onPick && index <= passed ? (
                  <button type="button" onClick={() => onPick(index)} className={cn("flex min-h-control w-full min-w-0 flex-col justify-center rounded-md md:items-center hover:bg-rail-raised", slim && "items-center")}>
                    {words}
                  </button>
                ) : (
                  <div className={cn("flex min-w-0 flex-col justify-center md:items-center", slim && "min-h-control items-center")}>{words}</div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
