"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import type { useOlderOrders } from "@/hooks/useOlderOrders";
import { useWhenSeen } from "@/hooks/useWhenSeen";

/** The end of a list of orders: older ones come when it is scrolled into view, or at this button. */
export function ShowOlder({ older }: { older: ReturnType<typeof useOlderOrders> }) {
  const end = useWhenSeen((entry) => void (entry.isIntersecting && older.hasMore && older.more()));
  // The button stays after the last page: removing it would drop the keyboard's focus to the page's body.
  const [had, setHad] = useState(false);
  if (older.hasMore && !had) setHad(true);
  if (!had && !older.hasMore && !older.error) return null;
  const over = !older.hasMore && !older.error;
  return (
    <div ref={end} className="flex flex-col items-center gap-2 py-2">
      {older.error ? <ErrorNote error={older.error} /> : null}
      <Button variant={over ? "ghost" : "quiet"} aria-disabled={over || older.pending || undefined} pending={older.pending} onClick={() => void (older.error ? older.retry() : older.more())}>
        {older.error ? "Try again" : over ? "That is all of them" : "Show older"}
      </Button>
    </div>
  );
}
