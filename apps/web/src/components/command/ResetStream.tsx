"use client";

import { RotateCcw } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Popover } from "@/components/ui/Popover";

/** Asks once, because a reset deletes every stored decision of the shared stream. Below 1180 px only the icon shows. */
export function ResetStream({ onReset, pending }: { onReset: () => Promise<unknown>; pending: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover
      open={open}
      onClose={() => setOpen(false)}
      // On a phone the panel hangs from the toolbar's left edge, so it cannot run off the screen.
      rootClassName="static md:relative"
      className="left-2 w-menu min-w-0 md:left-0 md:min-w-full"
      trigger={
        <Button variant="ghost" icon={RotateCcw} aria-label="Reset stream" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="sr-only min-[1180px]:not-sr-only">Reset stream</span>
        </Button>
      }
    >
      <div role="dialog" aria-label="Reset stream" className="flex flex-col gap-3 p-3">
        <p className="text-base text-primary">This clears every decision of the shared stream and starts again from the first row.</p>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button
            variant="ghost"
            pending={pending}
            className="text-primary"
            onClick={async () => {
              await onReset();
              setOpen(false);
            }}
          >
            Reset stream
          </Button>
        </div>
      </div>
    </Popover>
  );
}
