"use client";

import type { SVGProps } from "react";
import { useMorph } from "@/hooks/useMorph";
import { bandPath, linePath, type Point } from "@/lib/paths";

interface Props extends Omit<SVGProps<SVGPathElement>, "d" | "width" | "ref"> {
  top: readonly (Point | null)[];
  /** With it, the path is the area between the two. */
  bottom?: readonly (Point | null)[];
  /** The resting shape, where it is not simply the line or the area of these points (the edge of a stacked layer). */
  d?: string;
  /** The chart's width: after a resize the shape does not glide. */
  width: number;
}

/** A line or an area that glides to new data. A component, because a hook cannot run in a loop over series. */
export function MorphPath({ top, bottom, d, width, ...rest }: Props) {
  // An area has a gap wherever either edge has one.
  const edges = bottom ? [top.map((point, i) => (bottom[i] ? point : null)), bottom.map((point, i) => (top[i] ? point : null))] : [top];
  const shape = d ?? (bottom ? bandPath(top, bottom) : linePath(top));
  const path = useMorph(shape, edges, width);
  return <path ref={path} d={shape} {...rest} />;
}
