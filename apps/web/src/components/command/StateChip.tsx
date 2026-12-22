import { Check, CircleAlert, CircleX, Minus, ScrollText, type LucideIcon } from "lucide-react";
import { Chip, type ChipTone } from "@/components/ui/Chip";
import { stateView, type StateTone, type Status } from "@/lib/decision";

const ICON: Record<Status, LucideIcon> = {
  no_action: Minus,
  no_viable_action: CircleX,
  shadow_logged: ScrollText,
  awaiting_approval: CircleAlert,
  auto_executed: Check,
  approved: Check,
  declined: Minus,
};

const TONE: Record<StateTone, ChipTone> = { neutral: "muted", warn: "warn", critical: "critical", safe: "safe" };

/** The state of a decision: a word and an icon, tinted by its tone. Nominal has no fill. */
export function StateChip({ status }: { status: Status }) {
  const view = stateView(status);
  return (
    <Chip tone={TONE[view.tone]} icon={ICON[status]}>
      {view.label}
    </Chip>
  );
}
