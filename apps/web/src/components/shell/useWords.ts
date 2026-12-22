"use client";

import { useMemo } from "react";
import { wordsFor } from "@/lib/labels";
import { useWorkspace } from "@/state/workspace";

/** The chosen business's plain words. */
export function useWords() {
  const { activeSlug, detail } = useWorkspace();
  return useMemo(
    () =>
      wordsFor(
        activeSlug,
        detail
          ? { classes: detail.policy.class_definitions, safe_classes: detail.policy.safe_classes, columns: detail.schema_profile.columns, levers: detail.controllable_levers }
          : undefined,
      ),
    [activeSlug, detail],
  );
}
