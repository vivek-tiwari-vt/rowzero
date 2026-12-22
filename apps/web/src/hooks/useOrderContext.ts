import { useMemo } from "react";
import type { ColumnProfile, Insights, Lever } from "@/lib/api/types";
import { wordsFor, type IndustryWords } from "@/lib/labels";
import type { Share, Usual } from "@/lib/orders/standout";
import { classIdentity, classToken, type SeriesKey } from "@/lib/palette";
import { useWorkspace } from "@/state/workspace";

/** What it takes to show any order of the chosen business in plain words. */
export interface OrderContext {
  words: IndustryWords;
  safe: readonly string[];
  classes: readonly string[];
  columns: readonly ColumnProfile[];
  levers: readonly Lever[];
  threshold: number;
  colorOf: (problem: string) => SeriesKey;
  usual: readonly Usual[];
  shares: readonly Share[];
}

/** Null until the business is loaded. `insights` brings what is usual; without it nothing stands out yet. */
export function useOrderContext(insights: Insights | null): OrderContext | null {
  const { activeSlug, detail } = useWorkspace();
  return useMemo(() => {
    if (!detail) return null;
    const { class_definitions, safe_classes, ood_threshold } = detail.policy;
    const columns = detail.schema_profile.columns;
    const identity = classIdentity(Object.keys(class_definitions), safe_classes);
    return {
      words: wordsFor(activeSlug, { classes: class_definitions, safe_classes, columns, levers: detail.controllable_levers }),
      safe: safe_classes,
      classes: Object.keys(class_definitions),
      columns,
      levers: detail.controllable_levers,
      threshold: ood_threshold,
      colorOf: (problem) => classToken(identity, problem),
      usual: insights?.usual ?? [],
      shares: insights?.values ?? [],
    };
  }, [activeSlug, detail, insights]);
}
