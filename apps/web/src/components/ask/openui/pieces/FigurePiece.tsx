"use client";

import { FigureTile } from "@/components/charts/FigureTile";
import { useWords } from "@/components/shell/useWords";
import { Skeleton } from "@/components/ui/Skeleton";
import { formatOf, num, overOrders } from "@/lib/findings/screens";
import type { Row } from "@/lib/screens/rows";
import { Plain, useMissing } from "../Frame";

/** A loaded tile: label, figure and note with their gaps. */
const HEIGHT = 78;

export function FigurePiece({ title, rows, measure }: { title: string; rows: readonly Row[]; measure: string }) {
  const words = useWords();
  const missing = useMissing(rows);
  return (
    <Plain>
      {missing ? (
        <div className="flex flex-col gap-1" style={{ minHeight: HEIGHT }}>
          <p className="text-dense text-secondary">{title}</p>
          {missing.isWaiting ? <Skeleton className="h-8 max-w-menu" /> : <p className="text-dense text-muted">{missing.sentence}</p>}
        </div>
      ) : (
        <FigureTile data={{ label: title, value: num(rows[0][measure]), format: formatOf(measure), note: overOrders(rows[0], words) }} />
      )}
    </Plain>
  );
}
