export const ROW_WIDTH = 96;
export const PREDICTION_WIDTH = 152;
export const OOD_WIDTH = 96;
export const RESCUE_WIDTH = 184;
export const STATE_WIDTH = 152;
/** Row, Prediction, OOD, Rescue and State: the widths that never change while Signals is shown. */
export const FIXED_WIDTH = ROW_WIDTH + PREDICTION_WIDTH + OOD_WIDTH + RESCUE_WIDTH + STATE_WIDTH;
export const QUANTILE_WIDTH = 112;
export const SIGNALS_MIN = 120;
export const RESCUE_MIN = 120;
const CELL_PADDING = 24;

/** The narrowest grid that shows every fixed column once Signals is gone and Rescue has shrunk to its minimum. */
export const NARROWEST = FIXED_WIDTH - RESCUE_WIDTH + RESCUE_MIN;

export const RAIL_WIDTH = 288;
export const INSPECTOR_WIDTH = 400;
/** The hairlines between the rail, the grid and the inspector. */
const ZONE_BORDERS = 2;
/** From this viewport width a rail opened from its toggle docks, because the grid keeps its narrowest width beside it and the inspector. */
export const RAIL_DOCKS_FROM = RAIL_WIDTH + INSPECTOR_WIDTH + ZONE_BORDERS + NARROWEST;
/** The rail is open by default from this viewport width. */
export const RAIL_OPEN_FROM = 1680;

export interface GridLayout {
  signals: boolean;
  quantiles: boolean;
  signalsWidth: number;
}

/**
 * Decides which optional columns fit in a grid `width` px wide; 0 means not measured yet. Signals goes first, when its
 * track would be under 120 px; Rescue then takes the spare width, never under 120 px. P50 / P90 goes next.
 */
export function gridLayout(width: number, hasQuantiles: boolean): GridLayout {
  if (width === 0) return { signals: true, quantiles: hasQuantiles, signalsWidth: 0 };
  const quantiles = hasQuantiles && width >= NARROWEST + QUANTILE_WIDTH;
  const track = width - FIXED_WIDTH - (quantiles ? QUANTILE_WIDTH : 0);
  const signals = track >= SIGNALS_MIN;
  return { signals, quantiles, signalsWidth: signals ? track - CELL_PADDING : 0 };
}
