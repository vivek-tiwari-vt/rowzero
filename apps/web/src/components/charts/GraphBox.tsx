import { Check, Circle, CircleDot, Hand, Minus, X } from "lucide-react";
import type { CSSProperties } from "react";
import { Icon } from "@/components/ui/Icon";
import type { Tips } from "@/hooks/useTip";
import type { GraphNode } from "@/lib/charts";
import { cn } from "@/lib/cn";
import { Mark } from "./Mark";

const STATE = {
  waiting: { icon: Circle, word: "Waiting", tone: "text-muted", edge: "" },
  running: { icon: CircleDot, word: "Running", tone: "text-accent-text", edge: "border-accent-text" },
  done: { icon: Check, word: "Done", tone: "text-safe", edge: "" },
  skipped: { icon: Minus, word: "Skipped", tone: "text-muted", edge: "" },
  failed: { icon: X, word: "Failed", tone: "text-critical", edge: "border-critical" },
  needs_you: { icon: Hand, word: "Needs you", tone: "text-warn", edge: "border-warn" },
};

interface Props {
  node: GraphNode;
  index: number;
  count: number;
  tips: Tips;
  onPick?: (id: string) => void;
  style?: CSSProperties;
  isChosen?: boolean;
}

/** One step of a FlowGraph: a button when it can be opened. The tooltip has the name and note that do not fit. */
export function GraphBox({ node, index, count, tips, onPick, style, isChosen }: Props) {
  const { icon, tone, edge, ...state } = STATE[node.state];
  const word = node.word ?? state.word;
  return (
    <Mark
      index={index}
      count={count}
      content={{ label: node.label, rows: [{ value: word, isNote: true }, ...(node.note ? [{ value: node.note, isNote: true }] : [])] }}
      tips={tips}
      onPick={onPick && (() => onPick(node.id))}
      className={cn("flex flex-col justify-center overflow-hidden rounded-md border bg-panel px-2 text-left", edge, onPick && "press hover:bg-subtle", isChosen && "border-accent-text bg-accent-soft")}
      isCurrent={isChosen}
      style={style}
    >
      <span className="line-clamp-2 break-words text-dense font-medium">{node.label}</span>
      <span className={cn("flex items-center gap-1 text-micro", tone)}>
        <span className={cn("flex", node.state === "running" && "live-dot")}>
          <Icon as={icon} />
        </span>
        {word}
      </span>
      {node.note ? <span className="truncate text-micro text-muted">{node.note}</span> : null}
    </Mark>
  );
}
