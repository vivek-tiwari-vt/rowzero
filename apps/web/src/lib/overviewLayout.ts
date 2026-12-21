/** Width of the 2 by 2 KPI block in the overview band, in px. */
export const KPI_BLOCK = 240;
const GAP = 8;
/** A tile's 12 px padding on both sides and its two hairlines. */
const TILE_CHROME = 26;
/** Each chart tile needs at least this much width, or the class ribbon and then value at risk are left out. */
export const TILE_MIN = 200;
/** From this tile width the class ribbon names its classes; narrower, a colour dot stands for each. */
export const RIBBON_NAMES_FROM = 260;
/** The ribbon's label column when it names classes (dot and truncated name) and when it shows dots only, in px. */
export const RIBBON_NAME_COLUMN = 72;
export const RIBBON_DOT_COLUMN = 8;
/** The gap between a heatmap's label column and its cells. */
const LABEL_GAP = 8;
/** From this inner width a scope line has room for "last 48 rows" next to the longest chart title. */
export const LONG_SCOPE_INNER = 168;
/** From this inner width a header has room for a legend strip and the row count beside the title. */
export const LEGEND_COUNT_INNER = 216;
const COLUMN_PX = 4;
export const RIBBON_MIN_COLUMNS = 12;
export const RIBBON_MAX_COLUMNS = 48;

export interface OverviewLayout {
  /** The risk map always shows; the ribbon and value at risk are left out when they would be under `TILE_MIN`. */
  ribbon: boolean;
  valueAtRisk: boolean;
  /** Room inside each chart tile, in px; 0 until measured. */
  chartInner: number;
  ribbonNames: boolean;
  /** How many of the latest rows the ribbon draws: every column is at least 4 px wide. */
  ribbonColumns: number;
  /** The scope line may say "last 48 rows" instead of "48 rows". */
  longScope: boolean;
  /** A tile header with a legend strip has room for the row count too. */
  legendCount: boolean;
}

const clamp = (value: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, value));

/**
 * Which tiles the band shows in `width` px, its measured content width (0 means not measured yet). The KPI block always
 * shows; the charts share the width left beside it equally, and when three do not each get `TILE_MIN` the ribbon goes
 * first, then value at risk.
 */
export function overviewLayout(width: number): OverviewLayout {
  if (width === 0) return { ribbon: true, valueAtRisk: true, chartInner: 0, ribbonNames: false, ribbonColumns: 24, longScope: false, legendCount: false };
  const tile = (charts: number) => Math.floor((width - KPI_BLOCK - GAP * charts) / charts);
  const charts = tile(3) >= TILE_MIN ? 3 : tile(2) >= TILE_MIN ? 2 : 1;
  const ribbonNames = charts === 3 && tile(3) >= RIBBON_NAMES_FROM;
  const labels = ribbonNames ? RIBBON_NAME_COLUMN : RIBBON_DOT_COLUMN;
  const chartInner = tile(charts) - TILE_CHROME;
  return {
    ribbon: charts === 3,
    valueAtRisk: charts >= 2,
    chartInner,
    ribbonNames,
    ribbonColumns: clamp(Math.floor((tile(3) - TILE_CHROME - labels - LABEL_GAP) / COLUMN_PX), RIBBON_MIN_COLUMNS, RIBBON_MAX_COLUMNS),
    longScope: chartInner >= LONG_SCOPE_INNER,
    legendCount: chartInner >= LEGEND_COUNT_INNER,
  };
}

/**
 * The width the band lays its tiles out in, given its frame's measured width. When not even one chart tile gets `TILE_MIN`
 * beside the KPI block, the band is a strip wider than the frame: all four tiles, each chart tile `RIBBON_NAMES_FROM` wide.
 */
export function overviewContentWidth(width: number): number {
  if (width === 0 || width - KPI_BLOCK - GAP >= TILE_MIN) return width;
  return KPI_BLOCK + 3 * (GAP + RIBBON_NAMES_FROM);
}

/** "last 48 rows" when it fits, "48 rows" when it does not. */
export const rowsScope = (count: number, longScope: boolean): string => `${longScope ? "last " : ""}${count} rows`;
