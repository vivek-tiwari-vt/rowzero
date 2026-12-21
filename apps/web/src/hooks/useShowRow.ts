import { usePathname, useRouter } from "next/navigation";
import { useCallback } from "react";
import type { NotificationAction } from "@/lib/notifications";
import { useNotifications } from "@/state/notifications";
import { useWorkspace } from "@/state/workspace";

/** Runs a notification's action: selects the decision in the grid, opening the Command center first when needed. */
export function useShowRow() {
  const router = useRouter();
  const pathname = usePathname();
  const { activeSlug } = useWorkspace();
  const { requestRow } = useNotifications();
  return useCallback(
    (action: NotificationAction) => {
      requestRow({ slug: action.slug, rowId: action.rowId });
      if (pathname !== "/" || action.slug !== activeSlug) router.push(`/?ws=${encodeURIComponent(action.slug)}`);
    },
    [pathname, activeSlug, requestRow, router],
  );
}
