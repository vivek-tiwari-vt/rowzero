/** One corner in the path's fixed angle: x runs down to the right, y down to the left, z up. */
type Corner = readonly [number, number, number];

const COS30 = Math.sqrt(3) / 2;
const points = (corners: readonly Corner[]) => corners.map(([x, y, z]) => `${((x - y) * COS30).toFixed(1)},${((x + y) / 2 - z).toFixed(1)}`).join(" ");

/** The three faces that show of a block whose top lies at height `z`, back to front, as SVG polygon points. */
export function block(x: number, y: number, z: number, wide: number, deep: number, tall: number) {
  const [right, front, floor] = [x + wide, y + deep, z - tall];
  return {
    left: points([[x, front, z], [right, front, z], [right, front, floor], [x, front, floor]]),
    right: points([[right, y, z], [right, front, z], [right, front, floor], [right, y, floor]]),
    top: points([[x, y, z], [right, y, z], [right, front, z], [x, front, z]]),
  };
}
