import type { ReactNode } from "react";

/** Grows from its own position (0fr to 1fr). The caller owns the `open` state and the control that flips it. */
export function Disclosure({ open, children, id }: { open: boolean; children: ReactNode; id?: string }) {
  return (
    <div id={id} className="disclosure" data-open={open}>
      <div>{children}</div>
    </div>
  );
}
