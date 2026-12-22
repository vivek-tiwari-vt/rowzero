"use client";

import { cn } from "@/lib/cn";
import { spreadLabels } from "@/lib/arena";
import type { HeatGrid, HeatMark, ReferenceLine } from "@/lib/chartData";
import { useElementWidth } from "@/hooks/useElementWidth";
import { cssVar } from "@/lib/palette";
import { A11yTable } from "./A11yTable";
import { Appear } from "./Appear";
import { ChartShell } from "./ChartShell";
import { ChartTooltip } from "./ChartTooltip";
import { useDrawIn } from "./useDrawIn";
import { useHoverTip } from "./useHoverTip";

const GAP = 2;
/** The widest a row label column grows to. */
const MAX_LABEL = 144;
const DOT = 8;
/** Two reference-line labels are kept at least this many rows apart. */
const LINE_LABEL_GAP = 0.75;

interface Props<R> {
  /** Null draws the empty frame alone, `frameRows` rows tall. */
  grid: HeatGrid<R> | null;
  frameRows?: number;
  /** What the chart shows, for screen readers. */
  label: string;
  /** Row height in px. */
  cellHeight?: number;
  /** The rows share the height of the parent instead of `cellHeight` each. */
  fill?: boolean;
  /** Stream-fed charts never animate their marks. */
  live?: boolean;
  /** Horizontal lines at their true value; `at` is in row units from the top. Their labels sit in a gutter at the right, outside the cells. */
  referenceLines?: readonly ReferenceLine[];
  /** Makes every cell a button. */
  onSelect?: (mark: HeatMark<R>) => void;
  /** False leaves the figures out of the cells; the tooltip still carries them. */
  showText?: boolean;
  /** No gap and no rounding between cells, for a ribbon of narrow columns. */
  tight?: boolean;
  /** `dots` draws one dot per row in place of its label, named by a tooltip. */
  rowLabels?: "names" | "dots";
  /** Token keys of a dot before each row label, or the dot of each row in `dots` mode. */
  rowDots?: readonly string[];
  /** Overrides the width of the row label column, in px. */
  labelWidth?: number;
  /** Names the rows, beside the row labels or above them. */
  rowCaption?: string;
  rowCaptionAt?: "side" | "top";
  /** Names the columns, under the column labels. */
  colCaption?: string;
  /** Column labels wider than their column show on every second column, the first and last kept, instead of being truncated. */
  thin?: boolean;
  /** The captions are names quoted from the data: set them in mono. */
  mono?: boolean;
  /** One muted sentence in place of the grid. */
  empty?: string | null;
  className?: string;
}

const textWidth = (labels: readonly string[]) => Math.ceil(6.2 * Math.max(0, ...labels.map((text) => text.length))) + 4;

/** Rows by columns of stepped cells with a 2 px gap and radius sm: the risk map, class ribbon, priced lever grid and confusion matrices. */
export function Heatmap<R>({
  grid,
  frameRows = 3,
  label,
  cellHeight = 28,
  fill = false,
  live = false,
  referenceLines = [],
  onSelect,
  showText = true,
  tight = false,
  rowLabels = "names",
  rowDots,
  labelWidth,
  rowCaption,
  rowCaptionAt = "side",
  colCaption,
  thin = false,
  mono = false,
  empty,
  className,
}: Props<R>) {
  const animate = useDrawIn(live);
  const { ref, state, bind } = useHoverTip();
  const plot = useElementWidth();
  if (!grid) return <ChartShell label={label} empty={empty ?? ""} height={frameRows * (cellHeight + GAP)} fill={fill} className={className} table={null}>{null}</ChartShell>;
  const hasRowLabels = grid.rowLabels.some((text) => text !== "");
  const hasColLabels = grid.colLabels.some((text) => text !== "");
  const stagger = Math.min(0.02, 0.18 / Math.max(1, grid.cols));
  const gap = tight ? 0 : GAP;
  const dots = rowLabels === "dots";
  const labelPx = dots ? DOT : (labelWidth ?? Math.min(MAX_LABEL, textWidth(grid.rowLabels)));
  const captionAbove = rowCaption !== undefined && rowCaptionAt === "top";
  const captionBeside = rowCaption !== undefined && rowCaptionAt === "side";
  const gutter = referenceLines.length > 0 ? Math.min(MAX_LABEL, textWidth(referenceLines.map((line) => line.label))) : 0;
  let next = 1;
  const captionCol = captionBeside ? next++ : 0;
  const labelCol = hasRowLabels ? next++ : 0;
  const plotCol = next++;
  const gutterCol = gutter > 0 ? next++ : 0;
  const columns = [captionBeside ? "auto" : null, hasRowLabels ? `${labelPx}px` : null, "minmax(0, 1fr)", gutter > 0 ? `${gutter}px` : null].filter((track) => track !== null);
  const plotRow = captionAbove ? 2 : 1;
  const along = (pos: number) => `calc((100% - ${(grid.rows - 1) * gap}px) * ${pos / grid.rows} + ${Math.min(grid.rows - 1, Math.floor(pos)) * gap}px)`;
  const lineLabels = spreadLabels(
    referenceLines.map((line) => line.at),
    LINE_LABEL_GAP,
    LINE_LABEL_GAP / 2,
    grid.rows - LINE_LABEL_GAP / 2,
  );
  const colWidth = plot.width > 0 ? (plot.width - (grid.cols - 1) * gap) / grid.cols : Infinity;
  const thinned = thin && colWidth < textWidth(grid.colLabels);
  const last = grid.cols - 1;
  const showCol = (col: number) => !thinned || col === 0 || col === last || (col % 2 === 0 && col !== last - 1);
  const captionClass = cn("text-micro text-muted", mono && "font-mono");

  const cells = grid.cells.map((mark) => {
    const key = `${mark.row}-${mark.col}`;
    const handlers = bind(mark.tip, key);
    const name = `${mark.tip.title}: ${mark.tip.rows.map((row) => `${row.label} ${row.value}`).join(", ")}`;
    const shared = {
      className: cn("flex h-full w-full items-center justify-center text-micro num", tight ? "rounded-none" : "rounded-sm", mark.ring && "ring-2 ring-inset ring-primary"),
      style: { background: cssVar(mark.token), color: cssVar(mark.ink) },
      ...handlers,
    };
    return (
      <Appear key={key} animate={animate} delay={mark.col * stagger} className="min-h-0 min-w-0">
        {onSelect ? (
          <button type="button" aria-label={name} onClick={() => onSelect(mark)} {...shared}>
            {showText ? mark.text : null}
          </button>
        ) : (
          <div {...shared}>{showText ? mark.text : null}</div>
        )}
      </Appear>
    );
  });

  return (
    <ChartShell
      label={label}
      empty={empty}
      height={grid.rows * (cellHeight + gap)}
      fill={fill}
      interactive={onSelect !== undefined}
      className={className}
      table={
        <A11yTable
          caption={label}
          head={["Cell", "Figures"]}
          rows={grid.cells.map((mark) => [mark.tip.title, mark.tip.rows.map((row) => `${row.label} ${row.value}`).join(", ")])}
        />
      }
    >
      <div
        ref={ref}
        className={cn("relative grid gap-x-1", fill && "h-full")}
        style={{ gridTemplateColumns: columns.join(" "), gridTemplateRows: `${captionAbove ? "auto " : ""}${fill ? "minmax(0, 1fr)" : "auto"} auto auto` }}
      >
        {captionAbove ? (
          <p className={cn("truncate pb-1", captionClass)} style={{ gridRow: 1, gridColumn: `${(labelCol || plotCol)} / span ${labelCol ? 2 : 1}` }}>
            {rowCaption}
          </p>
        ) : null}
        {captionBeside ? (
          <p className={cn("flex items-center justify-center", captionClass)} style={{ gridRow: plotRow, gridColumn: captionCol, writingMode: "vertical-rl", transform: "rotate(180deg)" }}>
            {rowCaption}
          </p>
        ) : null}
        {hasRowLabels ? (
          <div
            className="num grid text-micro text-muted"
            style={{ gridRow: plotRow, gridColumn: labelCol, gap, gridTemplateRows: `repeat(${grid.rows}, ${fill ? "minmax(0, 1fr)" : `${cellHeight}px`})` }}
            aria-hidden
          >
            {grid.rowLabels.map((text, row) => {
              const dot = rowDots?.[row];
              return dots ? (
                <span key={row} title={text} className="flex items-center">
                  {dot ? <span className="size-2 shrink-0 rounded-full" style={{ background: cssVar(dot) }} /> : null}
                </span>
              ) : (
                <span key={row} title={text} className="flex min-w-0 items-center justify-end gap-1">
                  {dot ? <span className="size-2 shrink-0 rounded-full" style={{ background: cssVar(dot) }} /> : null}
                  <span className="min-w-0 truncate">{text}</span>
                </span>
              );
            })}
          </div>
        ) : null}
        <div ref={plot.ref} className="relative min-h-0" style={{ gridRow: plotRow, gridColumn: plotCol }}>
          <div className="grid h-full" style={{ gap, gridTemplateColumns: `repeat(${grid.cols}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${grid.rows}, ${fill ? "minmax(0, 1fr)" : `${cellHeight}px`})` }}>
            {cells}
          </div>
          {referenceLines.map((line) => (
            <div key={line.label} aria-hidden className="pointer-events-none absolute left-0 border-t border-dashed" style={{ top: along(line.at), right: -4, borderColor: cssVar(line.token) }} />
          ))}
        </div>
        {gutter > 0 ? (
          <div aria-hidden className="relative" style={{ gridRow: plotRow, gridColumn: gutterCol }}>
            {referenceLines.map((line, index) => (
              <span key={line.label} className="num absolute left-0 whitespace-nowrap text-micro" style={{ top: along(lineLabels[index]), transform: "translateY(-50%)", color: cssVar(line.token) }}>
                {line.label}
              </span>
            ))}
          </div>
        ) : null}
        {hasColLabels ? (
          <div className="num mt-1 grid text-micro text-muted" style={{ gridRow: plotRow + 1, gridColumn: plotCol, gap, gridTemplateColumns: `repeat(${grid.cols}, minmax(0, 1fr))` }} aria-hidden>
            {grid.colLabels.map((text, col) => (
              <span key={col} title={text} className={thinned ? "flex justify-center whitespace-nowrap" : "truncate px-1 text-center"}>
                {showCol(col) ? text : null}
              </span>
            ))}
          </div>
        ) : null}
        {colCaption ? (
          <p className={cn("truncate text-center", captionClass)} style={{ gridRow: plotRow + 2, gridColumn: plotCol }}>
            {colCaption}
          </p>
        ) : null}
        <ChartTooltip state={state} />
      </div>
    </ChartShell>
  );
}
