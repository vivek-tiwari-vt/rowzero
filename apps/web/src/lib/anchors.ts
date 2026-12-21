import type { Anchor } from "./api/types.ts";

export interface AnchorGroup {
  label: string;
  anchors: Anchor[];
}

/** Anchors grouped by the class they teach: the policy's classes in order, then any other label as it first appears. Empty classes are left out. */
export function groupAnchors(anchors: readonly Anchor[], classOrder: readonly string[]): AnchorGroup[] {
  const groups = new Map<string, Anchor[]>(classOrder.map((name) => [name, []]));
  for (const anchor of anchors) {
    const list = groups.get(anchor.assigned_label);
    if (list) list.push(anchor);
    else groups.set(anchor.assigned_label, [anchor]);
  }
  return [...groups].filter(([, list]) => list.length > 0).map(([label, list]) => ({ label, anchors: list }));
}
