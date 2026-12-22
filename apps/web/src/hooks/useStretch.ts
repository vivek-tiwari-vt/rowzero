import { useLayoutEffect, useRef, useState } from "react";
import { atRest, endsOf, redrawn, step, type Act, type Gesture, type Stretch } from "@/lib/stretch";

/** So the dots at both ends, 4 px in radius, stand inside. */
const PAD = 4;

interface Options {
  labels: readonly string[];
  /** Where point `index` stands, and where the plot begins and ends, in pixels. */
  x: (index: number) => number;
  left: number;
  right: number;
  /** The text of every `[data-say]` in the strip, for these points or, with null, for the whole chart. */
  words: (ends: readonly [number, number] | null) => string[];
}

/**
 * The points a person is reading. They are kept by name, so new data never makes the stretch mean other points. It is
 * written straight to the page: React draws nothing while it is dragged.
 */
export function useStretch({ labels, x, left, right, words }: Options) {
  const box = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [names, setNames] = useState<{ anchor: string; head: string } | null>(null);
  const gesture = useRef<Gesture>(atRest(null));
  const drawnFor = useRef(labels);
  const wasDrag = useRef(false);

  const found = names && { anchor: labels.indexOf(names.anchor), head: labels.indexOf(names.head) };
  const kept = found && found.anchor >= 0 && found.head >= 0 ? found : null;
  if (names && !kept) setNames(null);

  const paint = (stretch: Stretch | null) => {
    const ends = stretch && endsOf(stretch);
    const texts = words(ends);
    strip.current?.querySelectorAll("[data-say]").forEach((node, index) => {
      if (node.textContent !== texts[index]) node.textContent = texts[index] ?? "";
    });
    const plot = box.current;
    if (!plot) return;
    if (!ends) {
      delete plot.dataset.stretch;
      return;
    }
    const at = { start: left - PAD, from: x(ends[0]) - PAD, to: x(ends[1]) + PAD, end: right + PAD };
    for (const [name, value] of Object.entries(at)) plot.style.setProperty(`--stretch-${name}`, `${value}`);
    if (plot.dataset.stretch !== undefined) return;
    // The first one stands in its place at once; only what follows glides.
    plot.getBoundingClientRect();
    plot.dataset.stretch = "";
  };

  // After every drawing: new values or a new size have moved the points.
  useLayoutEffect(() => {
    gesture.current = redrawn(gesture.current, drawnFor.current, labels, kept);
    drawnFor.current = labels;
    paint(gesture.current.live);
  });

  const put = (next: Gesture) => {
    const now = gesture.current;
    gesture.current = next;
    if (next.live !== now.live) paint(next.live);
    if (next.kept !== now.kept) setNames(next.kept && { anchor: labels[next.kept.anchor], head: labels[next.kept.head] });
  };

  return {
    box,
    strip,
    kept,
    /** Passes on one pointer event and says whether a drag is under way, has just begun, or has just been let go. */
    send: (act: Act) => {
      const now = gesture.current;
      const next = step(now, act);
      const [was, is] = [now.press?.isDragging ?? false, next.press?.isDragging ?? false];
      if (act.type === "down") wasDrag.current = false;
      if (was && !is) wasDrag.current = true;
      if (next !== now) put(next);
      return { is, began: is && !was, kept: was && !is && act.type !== "cancel" ? next.kept : null };
    },
    keep: (stretch: Stretch | null) => put(atRest(stretch)),
    /** Whether the click now arriving is only the end of a drag. */
    endsDrag: () => wasDrag.current,
  };
}
