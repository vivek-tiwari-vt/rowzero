import { CircleAlert } from "lucide-react";
import { Chip } from "@/components/ui/Chip";
import type { Decision } from "@/lib/api/types";
import { outcomeText, type IndustryWords } from "@/lib/labels";

/** One word from the outcome list; only "Needs you" is tinted. */
export function StatusWord({ words, status }: { words: IndustryWords; status: Decision["execution_status"] }) {
  const { word, tone } = outcomeText(words, status);
  const waits = tone === "warn";
  return (
    <Chip tone={waits ? "warn" : "muted"} icon={waits ? CircleAlert : undefined} className={waits ? undefined : "px-0"}>
      {word}
    </Chip>
  );
}
