import type { Anchor, ColumnProfile, Decision, LaneMetrics, Lever, PreemptionDrill, RescueAction } from "./api/types.ts";
import type { ArenaLane } from "./arena.ts";
import { stateView } from "./decision.ts";
import { compact, integer, ms, pct, usd, usdDelta } from "./format.ts";
import { OOD_WATCH } from "./ood.ts";
import { classIdentity, classToken, divInk, divStep, divToken, rampInk, rampStep, rampToken, toneToken, type DivStep } from "./palette.ts";

type ConfusionMatrix = NonNullable<LaneMetrics["confusion"]>;

/** Tooltip content: a title and figure rows, each row optionally led by a token dot. */
export interface Tip {
  title: string;
  rows: { label: string; value: string; token?: string }[];
}

export interface HeatMark<R = null> {
  row: number;
  col: number;
  /** Token key of the fill, for example `heat-3`. */
  token: string;
  /** Token key of the text drawn on the fill. */
  ink: string;
  text: string | null;
  ring: boolean;
  tip: Tip;
  ref: R;
}

/** Row-major: `cells[row * cols + col]`. A label list of empty strings means the axis has no labels. */
export interface HeatGrid<R = null> {
  rows: number;
  cols: number;
  rowLabels: string[];
  colLabels: string[];
  cells: HeatMark<R>[];
}

/** Decisions arrive newest first, as `StreamViewState.decisions` holds them; a chart window is oldest to newest. */
const lastN = (decisions: readonly Decision[], n: number): Decision[] => decisions.slice(0, n).reverse();

const topProbability = (decision: Decision): number | null => {
  const values = Object.values(decision.class_probabilities).filter((value) => Number.isFinite(value));
  return values.length === 0 ? null : Math.max(...values);
};

/* ---------------------------------------------------------------- risk map */

export const CONFIDENCE_EDGES = [0, 0.5, 0.6, 0.7, 0.8, 0.9, 1] as const;
export const OOD_BIN_COUNT = 5;

export interface RiskCell {
  rows: number;
  valueAtRisk: number;
  /** The newest decision in the cell, or null for an empty cell. */
  newestId: string | null;
  confidence: readonly [number, number];
  ood: readonly [number, number];
}

export interface ReferenceLine {
  /** Position in row units from the top of the grid: 0 is the top edge, `rows` the bottom edge. */
  at: number;
  label: string;
  token: string;
}

const confidenceBin = (value: number): number => {
  let index = 0;
  while (index < CONFIDENCE_EDGES.length - 2 && value >= CONFIDENCE_EDGES[index + 1]) index += 1;
  return index;
};

const oodBin = (value: number): number => Math.min(OOD_BIN_COUNT - 1, Math.max(0, Math.floor(value * OOD_BIN_COUNT)));

const range = (lo: number, hi: number) => `${lo.toFixed(1)}–${hi.toFixed(1)}`;

/** Top class probability (x, 6 bins) against `ood_score` (y, 5 equal bins, high at the top); a cell sums `value_at_risk_usd`. */
export function riskMap(decisions: readonly Decision[], oodThreshold: number, selectedId: string | null = null) {
  const cols = CONFIDENCE_EDGES.length - 1;
  const sums = Array.from({ length: OOD_BIN_COUNT * cols }, () => ({ rows: 0, valueAtRisk: 0, newestId: null as string | null, selected: false }));
  let skipped = 0;
  for (const decision of decisions) {
    const top = topProbability(decision);
    if (top === null || !Number.isFinite(decision.ood_score)) {
      skipped += 1;
      continue;
    }
    const cell = sums[oodBin(decision.ood_score) * cols + confidenceBin(top)];
    cell.rows += 1;
    cell.valueAtRisk += decision.value_at_risk_usd;
    cell.newestId ??= decision.id;
    if (decision.id === selectedId) cell.selected = true;
  }
  const max = Math.max(0, ...sums.map((cell) => cell.valueAtRisk));
  const cells = Array.from({ length: OOD_BIN_COUNT * cols }, (_, index): HeatMark<RiskCell> => {
    const row = Math.floor(index / cols);
    const col = index % cols;
    const binIndex = OOD_BIN_COUNT - 1 - row;
    const sum = sums[binIndex * cols + col];
    const confidence = [CONFIDENCE_EDGES[col], CONFIDENCE_EDGES[col + 1]] as const;
    const ood = [binIndex / OOD_BIN_COUNT, (binIndex + 1) / OOD_BIN_COUNT] as const;
    const step = rampStep(sum.rows > 0 ? sum.valueAtRisk : null, [0, max]);
    return {
      row,
      col,
      token: rampToken("heat", step),
      ink: rampInk(step),
      text: sum.rows > 0 ? integer(sum.rows) : null,
      ring: sum.selected,
      tip: {
        title: `Confidence ${range(...confidence)}, OOD ${range(...ood)}`,
        rows: [
          { label: "Rows", value: integer(sum.rows) },
          ...(sum.rows > 0 ? [{ label: "Value at risk", value: usd(sum.valueAtRisk) }] : []),
        ],
      },
      ref: { rows: sum.rows, valueAtRisk: sum.valueAtRisk, newestId: sum.newestId, confidence, ood },
    };
  });
  const grid: HeatGrid<RiskCell> = {
    rows: OOD_BIN_COUNT,
    cols,
    rowLabels: Array.from({ length: OOD_BIN_COUNT }, (_, row) => range((OOD_BIN_COUNT - 1 - row) / OOD_BIN_COUNT, (OOD_BIN_COUNT - row) / OOD_BIN_COUNT)),
    colLabels: Array.from({ length: cols }, (_, col) => range(CONFIDENCE_EDGES[col], CONFIDENCE_EDGES[col + 1])),
    cells,
  };
  const referenceLines: ReferenceLine[] = [
    { at: (1 - OOD_WATCH) * OOD_BIN_COUNT, label: `Watch ${OOD_WATCH}`, token: "status-warn" },
    { at: (1 - oodThreshold) * OOD_BIN_COUNT, label: `Threshold ${oodThreshold}`, token: "status-critical" },
  ];
  return { grid, domain: [0, max] as const, referenceLines, skipped };
}

/* ------------------------------------------------------------- class ribbon */

export interface RibbonRef {
  decisionId: string;
}

/** Classes (rows, in policy order) against the last `n` decisions (columns, oldest to newest); a cell is the decision's own probability. */
export function classRibbon(decisions: readonly Decision[], classes: readonly string[], safe: readonly string[], n = 48) {
  const columns = lastN(decisions, n);
  const identity = classIdentity(classes, safe);
  const cells = classes.flatMap((name, row) =>
    columns.map((decision, col): HeatMark<RibbonRef> => {
      const raw = decision.class_probabilities[name];
      const probability = typeof raw === "number" && Number.isFinite(raw) ? raw : null;
      const step = rampStep(probability, [0, 1]);
      return {
        row,
        col,
        token: rampToken("cool", step),
        ink: rampInk(step),
        text: null,
        ring: false,
        tip: {
          title: decision.external_row_id,
          rows: [
            { label: name, value: probability === null ? "not measured" : pct(probability, 1), token: classToken(identity, name) },
            { label: "Predicted", value: decision.predicted_class },
          ],
        },
        ref: { decisionId: decision.id },
      };
    }),
  );
  const grid: HeatGrid<RibbonRef> = {
    rows: classes.length,
    cols: columns.length,
    rowLabels: [...classes],
    colLabels: columns.map(() => ""),
    cells,
  };
  return { grid, classTokens: classes.map((name) => classToken(identity, name)), columnIds: columns.map((decision) => decision.id) };
}

/* -------------------------------------------------------------- KPI series */

export interface SeriesPoint {
  id: string;
  label: string;
  value: number | null;
}

export type KpiSeries = Record<"rowsScored" | "atRisk" | "executed" | "netSaved", SeriesPoint[]>;

/** Running totals over the last `n` decisions, oldest to newest. Risky is any state other than nominal; executed is auto-executed or approved. */
export function kpiSeries(decisions: readonly Decision[], n = 48): KpiSeries {
  const series: KpiSeries = { rowsScored: [], atRisk: [], executed: [], netSaved: [] };
  let scored = 0;
  let risky = 0;
  let executed = 0;
  let saved = 0;
  for (const decision of lastN(decisions, n)) {
    scored += 1;
    if (decision.execution_status !== "no_action") risky += 1;
    if (decision.execution_status === "auto_executed" || decision.execution_status === "approved") {
      executed += 1;
      saved += decision.executed_action?.delta_ev_usd ?? 0;
    }
    const { id, external_row_id: label } = decision;
    series.rowsScored.push({ id, label, value: scored });
    series.atRisk.push({ id, label, value: risky });
    series.executed.push({ id, label, value: executed });
    series.netSaved.push({ id, label, value: saved });
  }
  return series;
}

/* ------------------------------------------------------------ value at risk */

export type RiskPoint = {
  id: string;
  index: number;
  label: string;
  valueAtRisk: number;
  stateLabel: string;
  /** Token of the marker for a row with a rescue, coloured by its state; null for a row without one. */
  marker: string | null;
};

export function valueAtRiskSeries(decisions: readonly Decision[], n = 48): RiskPoint[] {
  return lastN(decisions, n).map((decision, index) => {
    const state = stateView(decision.execution_status);
    return {
      id: decision.id,
      index,
      label: decision.external_row_id,
      valueAtRisk: decision.value_at_risk_usd,
      stateLabel: state.label,
      marker: decision.recommended_action ? toneToken(state.tone) : null,
    };
  });
}

/* ----------------------------------------------------------- anchor balance */

export interface Segment {
  key: string;
  label: string;
  /** Null is "not measured": no mark. */
  value: number | null;
  token: string;
  text: string | null;
}

/** Enabled anchors per class, policy classes first in order, then any label the policy does not list. */
export function anchorBalance(anchors: readonly Anchor[], classOrder: readonly string[], safe: readonly string[]) {
  const identity = classIdentity(classOrder, safe);
  const counts = new Map<string, number>(classOrder.map((name) => [name, 0]));
  for (const anchor of anchors) {
    if (anchor.is_enabled) counts.set(anchor.assigned_label, (counts.get(anchor.assigned_label) ?? 0) + 1);
  }
  const segments: Segment[] = [...counts].map(([name, count]) => ({ key: name, label: name, value: count, token: classToken(identity, name), text: integer(count) }));
  return { segments, total: segments.reduce((sum, segment) => sum + (segment.value ?? 0), 0), unobserved: segments.filter((segment) => segment.value === 0).map((segment) => segment.key) };
}

/* ---------------------------------------------------------------- lever grid */

export interface LeverAxisItem {
  value: string;
  /** The row's own setting for this lever: choosing it changes nothing. */
  unchanged: boolean;
}

export interface LeverPanel {
  /** Names the third lever's option; null when there is no third lever. */
  label: string | null;
  grid: HeatGrid<RescueAction | null>;
}

const sameChanges = (a: RescueAction["changes"], b: RescueAction["changes"]) => {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
};

/** The lever's options plus the row's current value when it is not among them, as the what-if selects offer them. */
function axisOf(lever: Lever, current: Readonly<Record<string, unknown>>): LeverAxisItem[] {
  const now = current[lever.column];
  const label = now === null || now === undefined ? "none" : String(now);
  const items = lever.options.map((option) => ({ value: String(option.value), unchanged: String(option.value) === label }));
  return items.some((item) => item.unchanged) ? items : [{ value: label, unchanged: true }, ...items];
}

const axisIndex = (axis: readonly LeverAxisItem[], changes: RescueAction["changes"], column: string): number =>
  axis.findIndex((item) => (column in changes ? !item.unchanged && item.value === String(changes[column]) : item.unchanged));

const describe = (changes: RescueAction["changes"]) =>
  Object.entries(changes)
    .map(([column, value]) => `${column} ${value}`)
    .join(", ");

/**
 * The what-if sweep as a grid: columns are the first lever's options, rows the second's, small multiples the third's.
 * Every sweep entry lands in exactly one cell; an entry that touches a fourth lever or repeats a cell is returned in `unplaced`.
 */
export function leverGrid(sweep: readonly RescueAction[], levers: readonly Lever[], current: Readonly<Record<string, unknown>>, recommended: RescueAction | null) {
  const [first, second, third] = levers;
  if (!first) return { columnLever: null, rowLever: null, panelLever: null, panels: [] as LeverPanel[], maxAbs: 0, unplaced: [...sweep] };
  const colAxis = axisOf(first, current);
  const rowAxis = second ? axisOf(second, current) : null;
  const panelAxis = third ? axisOf(third, current) : null;
  const rowCount = rowAxis?.length ?? 1;
  const panelCount = panelAxis?.length ?? 1;
  const known = new Set(levers.slice(0, 3).map((lever) => lever.column));
  const placed: (RescueAction | null)[] = Array.from({ length: panelCount * rowCount * colAxis.length }, () => null);
  const unplaced: RescueAction[] = [];
  for (const action of sweep) {
    const col = axisIndex(colAxis, action.changes, first.column);
    const row = second && rowAxis ? axisIndex(rowAxis, action.changes, second.column) : 0;
    const panel = third && panelAxis ? axisIndex(panelAxis, action.changes, third.column) : 0;
    const slot = (panel * rowCount + row) * colAxis.length + col;
    if (Object.keys(action.changes).some((column) => !known.has(column)) || col < 0 || row < 0 || panel < 0 || placed[slot] !== null) {
      unplaced.push(action);
    } else {
      placed[slot] = action;
    }
  }
  const maxAbs = Math.max(0, ...sweep.map((action) => Math.abs(action.delta_ev_usd)).filter(Number.isFinite));
  const panels = Array.from({ length: panelCount }, (_, panel): LeverPanel => {
    const cells = Array.from({ length: rowCount * colAxis.length }, (_, index): HeatMark<RescueAction | null> => {
      const row = Math.floor(index / colAxis.length);
      const col = index % colAxis.length;
      const action = placed[panel * rowCount * colAxis.length + index];
      const unchanged = colAxis[col].unchanged && (rowAxis?.[row].unchanged ?? true) && (panelAxis?.[panel].unchanged ?? true);
      const step: DivStep = action ? (divStep(action.delta_ev_usd, maxAbs) ?? 0) : 0;
      return {
        row,
        col,
        token: divToken(step),
        ink: divInk(step),
        text: action ? usdDelta(action.delta_ev_usd) : null,
        ring: action !== null && recommended !== null && sameChanges(action.changes, recommended.changes),
        tip: action
          ? {
              title: describe(action.changes),
              rows: [
                { label: "Net ΔEV", value: usdDelta(action.delta_ev_usd) },
                { label: "Cost", value: usd(action.total_cost_usd, 2) },
                { label: "Safe after", value: pct(action.p_safe_after, 1) },
              ],
            }
          : { title: unchanged ? "Current setting" : "Not priced", rows: [{ label: unchanged ? "Change" : "Reason", value: unchanged ? "none" : "not an allowed candidate" }] },
        ref: action,
      };
    });
    return {
      label: third && panelAxis ? `${third.column} ${panelAxis[panel].value}` : null,
      grid: {
        rows: rowCount,
        cols: colAxis.length,
        rowLabels: rowAxis ? rowAxis.map((item) => item.value) : [""],
        colLabels: colAxis.map((item) => item.value),
        cells,
      },
    };
  });
  return { columnLever: first.column, rowLever: second?.column ?? null, panelLever: third?.column ?? null, panels, maxAbs, unplaced };
}

/* --------------------------------------------------------- confusion matrix */

export interface ConfusionRef {
  actual: string;
  predicted: string;
  count: number;
  /** Share of the true class's rows; null when the class has no rows. */
  share: number | null;
}

/** Counts in cells, shaded by share of the true class. A trailing `other` column has no row. */
export function confusionShares(confusion: ConfusionMatrix | null): HeatGrid<ConfusionRef> | null {
  if (!confusion || confusion.counts.length === 0) return null;
  const rows = confusion.counts.length;
  const cols = confusion.labels.length;
  const cells = confusion.counts.flatMap((line, row) => {
    const total = line.reduce((sum, count) => sum + count, 0);
    return Array.from({ length: cols }, (_, col): HeatMark<ConfusionRef> => {
      const count = line[col] ?? 0;
      const share = total > 0 ? count / total : null;
      const step = rampStep(share, [0, 1]);
      return {
        row,
        col,
        token: rampToken("cool", step),
        ink: rampInk(step),
        text: integer(count),
        ring: false,
        tip: {
          title: `True ${confusion.labels[row]}, predicted ${confusion.labels[col]}`,
          rows: [
            { label: "Rows", value: integer(count) },
            { label: "Share of true class", value: share === null ? "no rows of this class" : pct(share, 1) },
          ],
        },
        ref: { actual: confusion.labels[row], predicted: confusion.labels[col], count, share },
      };
    });
  });
  return { rows, cols, rowLabels: confusion.labels.slice(0, rows), colLabels: [...confusion.labels], cells };
}

/* ---------------------------------------------------------------- latency */

export interface HistogramBin {
  lo: number;
  hi: number;
  count: number;
}

const percentile = (sorted: readonly number[], p: number): number => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))];

/** Equal-width bins over the measured `gpu_latency_ms`; P50 and P95 by nearest rank over the same values. */
export function latencyHistogram(decisions: readonly Decision[], binCount = 20) {
  const values = decisions.map((decision) => decision.gpu_latency_ms).filter(Number.isFinite).sort((a, b) => a - b);
  if (values.length === 0) return { n: 0, bins: [] as HistogramBin[], domain: null, p50: null, p95: null };
  const min = values[0];
  const max = values[values.length - 1];
  const count = max > min ? binCount : 1;
  const width = (max - min) / count;
  const bins: HistogramBin[] = Array.from({ length: count }, (_, index) => ({ lo: min + index * width, hi: min + (index + 1) * width, count: 0 }));
  for (const value of values) bins[width > 0 ? Math.min(count - 1, Math.floor((value - min) / width)) : 0].count += 1;
  return { n: values.length, bins, domain: [min, max] as const, p50: percentile(values, 0.5), p95: percentile(values, 0.95) };
}

export type LabelSide = "left" | "right";

/**
 * Which side of its line each label sits on, for lines at `xs` px in a plot `total` px wide and labels `widths` px wide.
 * A label goes to the side with more room unless that side runs off the plot or crosses another line, then to the other.
 */
export function labelSides(xs: readonly number[], widths: readonly number[], total: number, pad = 4): LabelSide[] {
  return xs.map((x, index) => {
    const span = widths[index] + pad;
    const others = xs.filter((_, at) => at !== index);
    const fits = (side: LabelSide) => {
      const [from, to] = side === "right" ? [x, x + span] : [x - span, x];
      return from >= 0 && to <= total && !others.some((other) => other > from && other < to);
    };
    const preferred: LabelSide = x < total / 2 ? "right" : "left";
    const other: LabelSide = preferred === "right" ? "left" : "right";
    return fits(preferred) || !fits(other) ? preferred : other;
  });
}

/* ------------------------------------------------------------- drill, forecast */

const DRILL_TOKENS = ["cool-3", "cool-5", "cool-7"] as const;

export function drillSegments(drill: Pick<PreemptionDrill, "flush_ms" | "restore_ms" | "refit_ms" | "recovery_ms">) {
  const steps = [
    { key: "flush", label: "Flush", value: drill.flush_ms },
    { key: "restore", label: "Restore", value: drill.restore_ms },
    { key: "refit", label: "Refit", value: drill.refit_ms },
  ];
  const segments: Segment[] = steps.map((step, index) => ({ ...step, token: DRILL_TOKENS[index], text: ms(step.value) }));
  return { segments, totalMs: drill.recovery_ms };
}

export interface ForecastRange {
  low: { key: string; value: number };
  high: { key: string; value: number };
  median: { key: string; value: number } | null;
}

/** The lowest and highest `pNN` quantile of the forecast, and `p50` when the API sent it; null with fewer than two quantiles. */
export function forecastRange(forecast: Decision["quantile_forecast"]): ForecastRange | null {
  if (!forecast) return null;
  const quantiles = Object.entries(forecast)
    .flatMap(([key, value]) => {
      const level = /^p(\d+)$/.exec(key);
      return level && Number.isFinite(value) ? [{ key, value, level: Number(level[1]) }] : [];
    })
    .sort((a, b) => a.level - b.level);
  if (quantiles.length < 2) return null;
  const median = quantiles.find((quantile) => quantile.level === 50);
  const pick = ({ key, value }: { key: string; value: number }) => ({ key, value });
  return { low: pick(quantiles[0]), high: pick(quantiles[quantiles.length - 1]), median: median ? pick(median) : null };
}

/* -------------------------------------------------------------- bar-row data */

export interface BarRow {
  key: string;
  label: string;
  /** Null is "not measured": no bar. */
  value: number | null;
  token: string;
  text: string | null;
  /** What the row says in muted text where `text` is null; "not measured" when left out. */
  missing?: string;
  tip?: Tip;
}

export const laneToken: Record<ArenaLane, string> = { cold_start_xgboost: "lane-xgboost", csv_prompt_llm: "lane-llm", rowzero_gpu: "lane-rowzero" };

/** Bars for P95 latency or cost per 10,000: one per lane, null where the API reported none. */
export function laneBars(lanes: readonly { id: ArenaLane; name: string }[], figures: Readonly<Record<ArenaLane, number | null>> | null, format: (value: number) => string, missing = "not measured"): BarRow[] {
  return lanes.map(({ id, name }) => {
    const value = figures?.[id] ?? null;
    return { key: id, label: name, value, token: laneToken[id], text: value === null ? null : format(value), missing };
  });
}

/** One bar of caught and missed exposure for a lane; a null side is left out. */
export function exposureSegments(lane: Pick<LaneMetrics, "exposure_caught_usd" | "exposure_missed_usd">): Segment[] {
  return [
    { key: "caught", label: "Caught", value: lane.exposure_caught_usd, token: "status-safe", text: lane.exposure_caught_usd === null ? null : usd(lane.exposure_caught_usd) },
    { key: "missed", label: "Missed", value: lane.exposure_missed_usd, token: "status-critical", text: lane.exposure_missed_usd === null ? null : usd(lane.exposure_missed_usd) },
  ];
}

/** One bar per class from the decision's own probabilities, in policy order. */
export function probabilityBars(decision: Pick<Decision, "class_probabilities">, classOrder: readonly string[], safe: readonly string[]): BarRow[] {
  const identity = classIdentity(classOrder, safe);
  const names = [...classOrder, ...Object.keys(decision.class_probabilities).filter((name) => !classOrder.includes(name))];
  return names.map((name) => {
    const value = decision.class_probabilities[name];
    const known = typeof value === "number" && Number.isFinite(value);
    return { key: name, label: name, value: known ? value : null, token: classToken(identity, name), text: known ? pct(value, 1) : null };
  });
}

/** The two inline bars of a profiled column: how much is empty, and how much of the file is distinct values. */
export function columnQualityBars(column: Pick<ColumnProfile, "null_rate" | "cardinality">, rowCount: number): BarRow[] {
  const distinct = rowCount > 0 ? Math.min(1, column.cardinality / rowCount) : null;
  return [
    { key: "null", label: "Empty", value: column.null_rate, token: "cool-4", text: pct(column.null_rate, 1) },
    { key: "distinct", label: "Distinct", value: distinct, token: "cool-4", text: distinct === null ? null : `${compact(column.cardinality)} of ${compact(rowCount)}` },
  ];
}
