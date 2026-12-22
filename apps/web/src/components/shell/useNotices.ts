"use client";

import { useCallback } from "react";
import { notice } from "@/lib/activity";
import { businessName } from "@/lib/businessName";
import type { ActivityLine } from "@/lib/api/types";
import { problemOf, wordsFor } from "@/lib/labels";
import { useWorkspace } from "@/state/workspace";
import { useWords } from "./useWords";

/** A line of the record as a sentence, in the words of the business it is about. */
export function useNotices() {
  const { activeSlug, workspaces } = useWorkspace();
  const words = useWords();
  return useCallback(
    (line: ActivityLine) => {
      const about = !line.workspace_slug || line.workspace_slug === activeSlug ? words : wordsFor(line.workspace_slug);
      const workspace = workspaces.find((candidate) => candidate.slug === line.workspace_slug);
      return { ...notice(line, (_, key) => problemOf(about, key).name, about.noun), business: workspace ? businessName(workspace) : null };
    },
    [activeSlug, words, workspaces],
  );
}
