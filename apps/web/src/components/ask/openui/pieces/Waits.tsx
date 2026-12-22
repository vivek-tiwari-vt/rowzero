import { Skeleton } from "@/components/ui/Skeleton";

/** The place of a list's or a table's rows while they are on their way, or why there are none. */
export function Waits({ missing }: { missing: { isWaiting: boolean; sentence: string } }) {
  return missing.isWaiting ? (
    <div className="flex flex-col gap-2">
      {[0, 1, 2, 3].map((row) => (
        <Skeleton key={row} className="h-control" />
      ))}
    </div>
  ) : (
    <p className="text-dense text-muted">{missing.sentence}</p>
  );
}
