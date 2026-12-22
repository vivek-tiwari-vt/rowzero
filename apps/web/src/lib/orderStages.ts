import type { ColorKey, FlowEdge, FlowNode } from "./charts.ts";
import { outcomeText, type IndustryWords } from "./labels/index.ts";

interface Link { source: string; target: string; orders: number }
type Outcome = Parameters<typeof outcomeText>[1];

/** What became of an order that looked wrong. The first status of each names it; colours are fixed (docs/03 2). */
const OUTCOMES: readonly { id: string; color: ColorKey; from: readonly [Outcome, ...Outcome[]] }[] = [
  { id: "started", color: "series-1", from: ["auto_executed", "approved"] },
  { id: "waiting", color: "series-2", from: ["awaiting_approval"] },
  { id: "declined", color: "series-3", from: ["declined"] },
  { id: "noted", color: "series-5", from: ["shadow_logged"] },
  { id: "no_fix", color: "series-4", from: ["no_viable_action"] },
];

/** Every order in at most eight boxes: came in, fine or looked wrong, and what was done. Empty boxes are left out. */
export function orderStages(links: readonly Link[], words: IndustryWords) {
  const sum = (keep: (link: Link) => boolean) => links.reduce((total, link) => (keep(link) ? total + link.orders : total), 0);
  const isProblem = (stage: string) => stage.startsWith("problem:");
  const fine = sum((link) => link.source === "arrived" && link.target === "fine");
  const wrong = sum((link) => link.source === "arrived" && isProblem(link.target));
  const done = OUTCOMES.map((outcome) => ({ ...outcome, orders: sum((link) => isProblem(link.source) && outcome.from.some((status) => status === link.target)) })).filter((outcome) => outcome.orders > 0);
  const nodes: FlowNode[] = [
    { id: "arrived", label: "Came in", stage: 0, color: "series-none" },
    ...(fine ? [{ id: "fine", label: outcomeText(words, "no_action").word, stage: 1, color: "series-none" as const }] : []),
    ...(wrong ? [{ id: "wrong", label: "Looked wrong", stage: 1, color: "series-1" as const }] : []),
    ...done.map(({ id, from, color }) => ({ id, label: outcomeText(words, from[0]).word, color, stage: 2 })),
  ];
  const edges: FlowEdge[] = [
    ...(fine ? [{ source: "arrived", target: "fine", value: fine }] : []),
    ...(wrong ? [{ source: "arrived", target: "wrong", value: wrong }] : []),
    ...done.map(({ id, orders }) => ({ source: "wrong", target: id, value: orders })),
  ];
  const of = (id: string) => done.find((outcome) => outcome.id === id)?.orders ?? 0;
  return { nodes, edges, arrived: fine + wrong, wrong, started: of("started"), waiting: of("waiting") };
}

/** The sentence over the chart; null when nothing came in. */
export function stagesFinding({ arrived, wrong, started, waiting }: ReturnType<typeof orderStages>, noun: IndustryWords["noun"]): string | null {
  if (!arrived) return null;
  const all = `${arrived.toLocaleString("en-US")} ${arrived === 1 ? noun.one : noun.many}`;
  if (!wrong) return arrived === 1 ? `The first ${noun.one} looked fine` : `All ${all} looked fine`;
  const some = `${wrong.toLocaleString("en-US")} of ${all} looked wrong`;
  if (started) return `${some}, and it started a fix for ${started === wrong && wrong > 1 ? "all of them" : started.toLocaleString("en-US")}`;
  if (waiting) return `${some}, and ${waiting.toLocaleString("en-US")} ${waiting === 1 ? "needs" : "need"} you`;
  return `${some}, and no fix was started`;
}
