import { useMemo } from "react";
import { queryTool } from "@/lib/api/client";
import { annotate, queryString, TOOLS, type Row } from "@/lib/screens/rows";

/** The read-only tools of `slug`, the only way a written screen gets figures. */
export function useQueryTools(slug: string) {
  return useMemo(
    () =>
      Object.fromEntries(
        TOOLS.map((tool) => [tool, async (args: Record<string, unknown>) => ({ rows: annotate(tool, args, (await queryTool(slug, tool, queryString(args))).rows as Row[]) })]),
      ),
    [slug],
  );
}
