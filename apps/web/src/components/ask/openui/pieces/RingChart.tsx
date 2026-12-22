"use client";

import { useContext } from "react";
import { Ring } from "@/components/charts/Ring";
import { useWords } from "@/components/shell/useWords";
import { CHART_HEIGHT } from "@/lib/charts";
import { formatOf, ringParts, shareFinding, tableOf, withoutFine } from "@/lib/findings/screens";
import { formatAs } from "@/lib/format";
import type { Row } from "@/lib/screens/rows";
import { Frame } from "../Frame";
import { Mode } from "../mode";
import { BarsChart, useGroups } from "./BarsPiece";

/** An average or a time has no whole, so it is drawn as bars instead. */
const ADDS = ["orders", "at_stake_usd", "worth_usd", "cost_usd"];
/** Small enough for the names to stand beside it in a preview's card. */
const PREVIEW = 112;

export function RingChart({ title, rows }: { title: string; rows: readonly Row[] }) {
  return rows.length && !ADDS.includes(String(rows[0].measure)) ? <BarsChart title={title} rows={rows} /> : <Shares title={title} rows={rows} />;
}

function Shares({ title, rows: all }: { title: string; rows: readonly Row[] }) {
  const words = useWords();
  const { isPreview } = useContext(Mode);
  const rows = withoutFine(all);
  const groups = useGroups(rows);
  const measure = rows[0]?.measure;
  const mayGoWrong = rows[0]?.by === "problem";
  const format = formatOf(measure);
  const parts = ringParts(groups);
  const total = parts.reduce((sum, part) => sum + (part.value ?? 0), 0);
  return (
    <Frame
      title={title}
      rows={rows}
      mayGoWrong={mayGoWrong}
      kind="ring"
      height={CHART_HEIGHT.low}
      previewHeight={PREVIEW}
      finding={shareFinding(groups, measure, words, mayGoWrong)}
      howToRead={`The whole ring is everything${mayGoWrong ? " that may go wrong" : ""}; each part is one group's share of it.`}
      table={tableOf(rows, words)}
    >
      {/* A small ring has no room for the total; the headline says the share. */}
      {(height) => <Ring parts={parts} format={format} height={height} centre={isPreview ? "" : formatAs(format, total)} centreLabel={isPreview ? "" : mayGoWrong ? "may go wrong" : "in all"} />}
    </Frame>
  );
}
