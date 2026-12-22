import { TriangleAlert } from "lucide-react";
import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import { cn } from "@/lib/cn";
import type { LiveState as Live } from "@/lib/live";
import { withBusiness } from "@/lib/pages";
import { useWorkspace } from "@/state/workspace";

const DOT = { safe: "bg-safe", muted: "border border-muted" } as const;
const INK = { safe: "text-secondary", warn: "text-warn", muted: "text-muted" } as const;

/** Whether things are running, said once for the whole app (a part that is down is named here). */
export function LiveState({ live }: { live: Live }) {
  const { activeSlug } = useWorkspace();
  return (
    <Link href={withBusiness("/app/record", activeSlug)} title={live.text} className={cn("inline-flex min-h-control min-w-control items-center justify-center gap-2 rounded-md px-2 text-base hover:bg-subtle max-md:min-h-touch max-md:min-w-touch", INK[live.tone])}>
      {live.tone === "warn" ? <Icon as={TriangleAlert} /> : <span aria-hidden className={cn("size-dot shrink-0 rounded-full", DOT[live.tone])} />}
      <span role="status" className="max-md:sr-only">
        {live.text}
      </span>
    </Link>
  );
}
