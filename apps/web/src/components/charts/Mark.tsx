import { useId, type CSSProperties, type FocusEvent, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { TipContent, Tips } from "@/hooks/useTip";
import { Tooltip } from "./Tooltip";

const marksOf = (element: Element) => [...(element.closest("[data-marks]")?.querySelectorAll<HTMLElement>("[data-mark]") ?? [])];

interface Props {
  index: number;
  count: number;
  /** Marks in a row of a grid, so up and down move by one row. */
  columns?: number;
  content: TipContent;
  tips: Tips;
  /** Set when something else, an arc beside its row, shows this mark's tooltip too. */
  tipId?: string;
  onPick?: () => void;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
}

/**
 * One measured thing: a button when it can be opened. Up to 12 buttons are each a Tab stop; more, and pictures,
 * are one stop walked with the arrow keys.
 */
export function Mark({ index, count, columns = 1, content, tips, tipId, onPick, className, style, children }: Props) {
  const roving = !onPick || count > 12;
  const ownId = useId();
  const id = tipId ?? ownId;
  const bound = tips.bind(id);
  const name = `${content.label}: ${content.rows.map((row) => [row.label, row.value].filter(Boolean).join(" ")).join(", ")}`;
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns }[event.key];
    if (!roving || step === undefined) return;
    event.preventDefault();
    const marks = marksOf(event.currentTarget);
    marks[marks.indexOf(event.currentTarget) + step]?.focus();
  };
  const onFocus = (event: FocusEvent<HTMLElement>) => {
    bound.onFocus(event);
    if (roving) tips.setCurrent(index);
  };
  const Element = onPick ? "button" : "div";
  // The last mark takes over when the one that was current has left the data.
  const stop = Math.min(tips.current, count - 1);
  return (
    <>
      <Element
        {...bound}
        onFocus={onFocus}
        onKeyDown={onKeyDown}
        onClick={onPick}
        type={onPick ? "button" : undefined}
        role={onPick ? undefined : "img"}
        aria-label={name}
        tabIndex={roving && index !== stop ? -1 : 0}
        data-mark
        // For the legend: the colour names the thing.
        data-color={content.rows.find((row) => row.color)?.color}
        className={className}
        style={style}
      >
        {children}
      </Element>
      {tips.at?.id === id ? createPortal(<Tooltip tip={{ ...content, x: tips.at.x, y: tips.at.y, isLeaving: tips.at.isLeaving, onGone: tips.gone }} />, tips.at.plot) : null}
    </>
  );
}
