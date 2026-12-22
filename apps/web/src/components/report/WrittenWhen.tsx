"use client";

import { useReportTime } from "@/hooks/useReport";
import type { Decision } from "@/lib/api/types";
import { utcStamp } from "@/lib/format";

export function WrittenWhen({ order }: { order: Decision }) {
  const at = useReportTime(order);
  // The line is held from the start, so the time arriving moves nothing.
  return <p className="text-dense text-muted">{at ? `Written ${utcStamp(at)}.` : "\u00a0"}</p>;
}
