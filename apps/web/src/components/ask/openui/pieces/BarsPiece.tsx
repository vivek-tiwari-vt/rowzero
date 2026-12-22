"use client";

import { useContext } from "react";
import { BarRows } from "@/components/charts/BarRows";
import { useWords } from "@/components/shell/useWords";
import { useOrderContext } from "@/hooks/useOrderContext";
import type { Datum } from "@/lib/charts";
import { formatOf, groupName, leadFinding, num, tableOf, text, withoutFine } from "@/lib/findings/screens";
import { outcomeColor, type Status } from "@/lib/findings/results";
import type { Row } from "@/lib/screens/rows";
import { Frame } from "../Frame";
import { Mode } from "../mode";

/** A problem and an outcome keep their colour on every screen. */
export function useGroups(rows: readonly Row[]): Datum[] {
  const words = useWords();
  const context = useOrderContext(null);
  return rows.map((row) => ({
    id: text(row.group),
    label: groupName(words, row),
    value: num(row.value),
    color: row.by === "status" ? outcomeColor(text(row.group) as Status) : row.by === "problem" ? context?.colorOf(text(row.group)) : undefined,
  }));
}

/** The first of these is drawn; the table holds the rest. */
const MOST = 6;
/** A preview is low: more rows than this would be cut. */
const FEW = 5;

export function BarsChart({ title, rows: all }: { title: string; rows: readonly Row[] }) {
  const words = useWords();
  const rows = withoutFine(all);
  const groups = useGroups(rows);
  const measure = rows[0]?.measure;
  const { isPreview } = useContext(Mode);
  return (
    <Frame
      title={title}
      rows={rows}
      mayGoWrong={rows[0]?.by === "problem"}
      kind="rows"
      finding={leadFinding(groups, measure, words)}
      howToRead="Each bar is one group; the longer it is, the higher its figure. The table holds every group."
      table={tableOf(rows, words)}
    >
      {(height, size) =>
        size === "full" ? <BarRows rows={groups} format={formatOf(measure)} /> : <BarRows rows={groups.slice(0, isPreview ? FEW : MOST)} format={formatOf(measure)} height={height} fills />
      }
    </Frame>
  );
}
