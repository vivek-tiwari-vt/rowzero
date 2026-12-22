"use client";

import { useCallback } from "react";
import { businessName } from "@/lib/businessName";
import type { ActivityLine } from "@/lib/api/types";
import { noticeIn, wordsOfLine } from "@/lib/record/said";
import { useWorkspace } from "@/state/workspace";
import { useWords } from "./useWords";

/** A line of the record as a sentence, in the words of the business it is about. */
export function useNotices() {
  const { activeSlug, workspaces } = useWorkspace();
  const words = useWords();
  return useCallback(
    (line: ActivityLine) => {
      const workspace = workspaces.find((candidate) => candidate.slug === line.workspace_slug);
      return { ...noticeIn(line, wordsOfLine(line, { slug: activeSlug, words }, workspaces)), business: workspace ? businessName(workspace) : null };
    },
    [activeSlug, words, workspaces],
  );
}
