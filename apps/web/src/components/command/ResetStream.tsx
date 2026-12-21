"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Popover } from "@/components/ui/Popover";

/** Asks once, because a reset deletes every stored decision of the shared stream. */
export function ResetStream({ onReset, pending }: { onReset: () => Promise<unknown>; pending: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover
      open={open}
      onClose={() => setOpen(false)}
      className="w-menu"
      trigger={
        <Button variant="ghost" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>
          Reset stream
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
