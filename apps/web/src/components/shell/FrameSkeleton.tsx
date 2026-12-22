"use client";

import { usePathname } from "next/navigation";
import { PageColumn } from "@/components/ui/PageColumn";
import { Skeleton } from "@/components/ui/Skeleton";
import { isNarrowPage } from "@/lib/pages";

/** The app's frame with nothing in it yet: the menu, the bar and the page stand where they will. */
export function FrameSkeleton() {
  const pathname = usePathname();
  return (
    <div aria-busy className="flex h-dvh flex-col md:flex-row">
      {/* The menu's default width and the handle beside it, as in AppFrame. */}
      <div className="hidden shrink-0 bg-rail md:block" style={{ width: 232 }} />
      <div className="handle hidden md:block" />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="h-bar shrink-0" />
        <div className="gutter flex-1 overflow-y-auto">
          <PageColumn isNarrow={isNarrowPage(pathname)}>
            <Skeleton className="h-band" />
          </PageColumn>
        </div>
      </div>
      <div className="h-bar shrink-0 bg-rail md:hidden" />
    </div>
  );
}
