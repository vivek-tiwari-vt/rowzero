import { CircleAlert, CircleCheck, Info, TriangleAlert, type LucideIcon } from "lucide-react";
import { Icon } from "@/components/ui/Icon";
import type { NotificationTone } from "@/lib/notifications";

const LOOK: Record<NotificationTone, { glyph: LucideIcon; circle: string }> = {
  warn: { glyph: TriangleAlert, circle: "bg-warn-bg text-warn" },
  critical: { glyph: CircleAlert, circle: "bg-critical-bg text-critical" },
  safe: { glyph: CircleCheck, circle: "bg-safe-bg text-safe" },
  muted: { glyph: Info, circle: "bg-subtle text-muted" },
};

/** The icon in a tinted circle that opens every notification and toast. */
export function NotificationIcon({ tone }: { tone: NotificationTone }) {
  const { glyph, circle } = LOOK[tone];
  return (
    <span className={`inline-flex size-6 shrink-0 items-center justify-center rounded-full ${circle}`}>
      <Icon as={glyph} />
    </span>
  );
}
