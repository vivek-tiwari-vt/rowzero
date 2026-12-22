import { Skeleton } from "@/components/ui/Skeleton";

/** The app's frame with nothing in it yet: the menu, the bar and the page stand where they will. */
export function FrameSkeleton() {
  return (
    <div aria-busy className="flex h-dvh flex-col md:flex-row">
      {/* The menu's default width in AppFrame. */}
      <div className="hidden shrink-0 bg-rail md:block" style={{ width: 232 }} />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="h-bar shrink-0 border-b bg-panel" />
        <div className="flex-1 p-4 md:p-8">
          <Skeleton className="h-band" />
        </div>
      </div>
      <div className="h-bar shrink-0 bg-rail md:hidden" />
    </div>
  );
}
