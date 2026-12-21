import type { ArenaLane } from "@/lib/arena";
import { laneToken } from "@/lib/chartData";
import { cssVar } from "@/lib/palette";

/** The lane's identity colour as an 8 px dot, always beside the lane's name. */
export function LaneDot({ lane }: { lane: ArenaLane }) {
  return <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: cssVar(laneToken[lane]) }} />;
}
