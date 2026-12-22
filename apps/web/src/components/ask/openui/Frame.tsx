"use client";

import { useIsQueryLoading } from "@openuidev/react-lang";
import { useContext, type ReactNode } from "react";
import { ChartCard, FULL_HEIGHT, type ChartSize } from "@/components/charts/ChartCard";
import { Legend } from "@/components/charts/Legend";
import { Silhouette, type Waiting } from "@/components/charts/Silhouette";
import { useWords } from "@/components/shell/useWords";
import { Card } from "@/components/ui/Card";
import { CHART_HEIGHT, type LegendItem, type TableData } from "@/lib/charts";
import { sourceOf } from "@/lib/findings/screens";
import type { Row } from "@/lib/screens/rows";
import { Mode } from "./mode";

export const FAILED = "These figures could not be loaded.";

/** For a piece's rows: still on their way, or why there are none. Null when there is something to draw. */
export function useMissing(rows: readonly Row[]): { isWaiting: boolean; sentence: string } | null {
  const { isWriting, isFailed } = useContext(Mode);
  const loading = useIsQueryLoading();
  const { noun } = useWords();
  if (rows.length) return null;
  // shortcut: one failed query marks every empty piece; the library does not say which query a piece reads.
  return { isWaiting: loading || isWriting, sentence: isFailed ? FAILED : `Fills in once there are ${noun.many} to show.` };
}

interface Props {
  title: string;
  rows: readonly Row[];
  finding: string;
  howToRead: string;
  table: TableData;
  kind: Waiting["kind"];
  height?: number;
  previewHeight?: number;
  legend?: readonly LegendItem[];
  /** The rows leave out what has nothing wrong. */
  mayGoWrong?: boolean;
  children: (height: number, size: ChartSize) => ReactNode;
}

/** Every chart of a written screen: a chart card, or the bare chart in a preview. */
export function Frame({ title, rows, finding, howToRead, table, kind, height = CHART_HEIGHT.mid, previewHeight = CHART_HEIGHT.low, legend, mayGoWrong, children }: Props) {
  const mode = useContext(Mode);
  const { noun } = useWords();
  const missing = useMissing(rows);
  const waiting = missing?.isWaiting ? { kind } : null;
  const empty = missing && !waiting ? missing.sentence : null;

  if (mode.isPreview) {
    return (
      <div className="flex h-full min-w-0 flex-col gap-2">
        {/* Two dense lines, held before the headline is known. */}
        <p className="line-clamp-2 text-dense text-secondary" style={{ minHeight: 38 }}>
          {empty ?? (waiting ? "" : finding)}
        </p>
        <div className="relative my-auto" style={{ minHeight: CHART_HEIGHT.low }}>
          {waiting ? <Silhouette {...waiting} className="wait-in" onAnimationEnd={() => {}} /> : missing ? null : children(previewHeight, "card")}
        </div>
        {legend && !missing ? <Legend items={legend} /> : null}
      </div>
    );
  }
  const tall = mode.height ?? height;
  const words = {
    finding: waiting ? "" : empty ? title : finding || title,
    // Never the title twice: without a headline the title is the heading.
    shows: waiting || (finding && !empty) ? title : empty === FAILED ? "No figures to show." : "Nothing to compare yet.",
    howToRead,
    source: sourceOf(rows, { noun }, mayGoWrong),
    table,
  };
  return (
    <ChartCard words={words} waiting={waiting} empty={empty} height={tall} legend={legend}>
      {(size) => children(size === "full" ? FULL_HEIGHT : tall, size)}
    </ChartCard>
  );
}

/** A card for what is not a chart. */
export function Plain({ children }: { children: ReactNode }) {
  return useContext(Mode).isPreview ? <div>{children}</div> : <Card>{children}</Card>;
}
