import { useId, type CSSProperties, type FocusEvent, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { TipContent, Tips } from "@/hooks/useTip";
import { keyStep } from "@/lib/pointer";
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
  /** The mark is itself the shape that goes quiet while another is pointed at. */
  isInk?: boolean;
  /** The one of its group that is shown in detail. */
  isCurrent?: boolean;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
}

/**
 * One measured thing: a button when it can be opened. Up to 12 buttons are each a Tab stop; more, and pictures,
 * are one stop walked with the arrow keys.
 */
export function Mark({ index, count, columns = 1, content, tips, tipId, onPick, isInk, isCurrent, className, style, children }: Props) {
  const roving = !onPick || count > 12;
  const ownId = useId();
  const id = tipId ?? ownId;
  const bound = tips.bind(id);
  const name = `${content.label}: ${content.rows.map((row) => [row.label, row.value].filter(Boolean).join(" ")).join(", ")}`;
  const isOn = tips.at?.id === id && !tips.at.isLeaving;
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape") {
      if (!tips.at || tips.at.isLeaving) return;
      // Says "used", so a dialog or panel around the chart stays open.
      event.preventDefault();
      tips.hide();
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const marks = marksOf(event.currentTarget);
    const next = keyStep(event.key, marks.indexOf(event.currentTarget), marks.length, { down: columns });
    if (next === null) return;
    event.preventDefault();
    marks[next]?.focus();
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
        aria-current={isCurrent || undefined}
        tabIndex={roving && index !== stop ? -1 : 0}
        data-mark
        // Undefined when off: "false" would still match the selectors.
        data-on={isOn || undefined}
        data-ink={isInk || undefined}
        // For the legend: the colour names the thing.
        data-color={content.rows.find((row) => row.color)?.color}
        className={className}
        style={style}
      >
        {children}
      </Element>
      {tips.at?.id === id ? createPortal(<Tooltip {...content} tips={tips} isLeaving={tips.at.isLeaving} />, tips.at.plot) : null}
    </>
  );
}
