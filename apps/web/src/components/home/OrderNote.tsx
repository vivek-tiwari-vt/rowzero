import type { ReactNode } from "react";
import { OrderGrid } from "./OrderGrid";

/** What stands where orders would, at the height of one, so little moves when they come or go. */
export function OrderNote({ children }: { children: ReactNode }) {
  return (
    <div className="grid">
      <div aria-hidden className="invisible col-start-1 row-start-1">
        <OrderGrid orders={null} count={1} columns={3} />
      </div>
      <div className="col-start-1 row-start-1 border-t py-3">{children}</div>
    </div>
  );
}
