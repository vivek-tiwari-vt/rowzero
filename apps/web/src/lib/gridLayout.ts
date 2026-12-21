/** Row, Prediction, OOD, Rescue and State: the widths that never change while Signals is shown. */
export const FIXED_WIDTH = 104 + 152 + 72 + 168 + 128;
export const QUANTILE_WIDTH = 112;
export const SIGNALS_MIN = 120;
export const RESCUE_MIN = 120;
const CELL_PADDING = 24;

export interface GridLayout {
  signals: boolean;
  quantiles: boolean;
  signalsWidth: number;
}

/** Decides which optional columns fit in a grid `width` px wide; 0 means not measured yet. */
export function gridLayout(width: number, hasQuantiles: boolean): GridLayout {
  if (width === 0) return { signals: true, quantiles: hasQuantiles, signalsWidth: 0 };
  const quantiles = hasQuantiles && width >= FIXED_WIDTH + QUANTILE_WIDTH;
  const track = width - FIXED_WIDTH - (quantiles ? QUANTILE_WIDTH : 0);
  const signals = track >= SIGNALS_MIN;
  return { signals, quantiles, signalsWidth: signals ? track - CELL_PADDING : 0 };
}
