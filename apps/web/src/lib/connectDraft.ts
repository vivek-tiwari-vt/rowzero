import type { ColumnProfile, IngestResponse, VisionDraft } from "./api/types.ts";
import type { Segment } from "./chartData.ts";
import { integer } from "./format.ts";
import { parseMoney } from "./money.ts";
import { classIdentity, classToken, type SeriesKey } from "./palette.ts";

export type Cell = string | number;
export type Row = Record<string, unknown>;
type ColumnKind = ColumnProfile["kind"];
type PiiKind = NonNullable<ColumnProfile["pii_kind"]>;

// Limits mirror the API: vision.MAX_IMAGE_BYTES, deps.MAX_UPLOAD_BYTES, gpu MIN_ANCHORS,
// workspace_builder.MAX_ANCHORS, WorkspaceCreate.class_descriptions, profiler.MAX_LEVER_OPTIONS.
export const IMAGE_LIMIT_MB = 4;
export const TABLE_LIMIT_MB = 25;
export const MIN_ANCHORS = 2;
export const MAX_ANCHORS = 32;
export const MIN_CLASSES = 2;
export const MAX_CLASSES = 10;
export const MIN_LEVERS = 1;
export const MAX_LEVERS = 4;
export const MIN_LEVER_OPTIONS = 2;
export const NAME_MAX = 80;
const SLUG = /^[a-z][a-z0-9_]{2,39}$/;
const MB = 1024 * 1024;

export interface ClassRow {
  id: number;
  name: string;
  meaning: string;
  safe: boolean;
}

export interface LeverChoice {
  value: Cell;
  cost: string;
}

export interface Draft {
  kind: "table" | "image" | null;
  /** The uploaded table, kept so Launch can send it. Images are never sent again. */
  file: File | null;
  fileName: string;
  rowCount: number;
  columns: ColumnProfile[];
  /** The masked sample rows the API returned. */
  rows: Row[];
  draft: VisionDraft | null;
  target: string | null;
  valueColumn: string | null;
  /** Selected lever columns in the order they were marked, each with its options. */
  levers: Record<string, LeverChoice[]>;
  classes: ClassRow[];
  classesTouched: boolean;
  /** Sample row index to class id. */
  tags: Record<number, number>;
  name: string;
  policy: string;
}

export const EMPTY: Draft = {
  kind: null,
  file: null,
  fileName: "",
  rowCount: 0,
  columns: [],
  rows: [],
  draft: null,
  target: null,
  valueColumn: null,
  levers: {},
  classes: [],
  classesTouched: false,
  tags: {},
  name: "",
  policy: "",
};

export const baseName = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

export function checkFile(file: Pick<File, "name" | "size" | "type">): string | null {
  const size = (file.size / MB).toFixed(1);
  if (/^image\/(png|jpeg|webp)$/.test(file.type)) {
    return file.size > IMAGE_LIMIT_MB * MB ? `${file.name} is ${size} MB. Images can be at most ${IMAGE_LIMIT_MB} MB; resize it and try again.` : null;
  }
  if (/\.(csv|parquet)$/i.test(file.name)) {
    return file.size > TABLE_LIMIT_MB * MB ? `${file.name} is ${size} MB. Tables can be at most ${TABLE_LIMIT_MB} MB; upload a smaller file.` : null;
  }
  return `${file.name} is not a CSV, Parquet, PNG, JPEG or WebP file. Choose another file.`;
}

const MASKED = /^<(email|phone|ssn|card):[0-9a-f]+>$/;
const maskKind = (value: unknown): PiiKind | undefined => (typeof value === "string" ? (MASKED.exec(value)?.[1] as PiiKind | undefined) : undefined);

/** An image draft has no profiler output, so the columns are read off its sample rows the way the profiler reads a table. */
export function columnsFromDraft(draft: VisionDraft): ColumnProfile[] {
  const names = [...new Set([...Object.keys(draft.columns), ...draft.sample_rows.flatMap((row) => Object.keys(row))])];
  return names.map((name) => {
    const present = draft.sample_rows.map((row) => row[name]).filter((value) => value !== null && value !== undefined);
    const cardinality = new Set(present.map(String)).size;
    const piiKind = present.length > 0 && present.every((value) => maskKind(value)) ? (maskKind(present[0]) ?? null) : null;
    return {
      name,
      kind: present.length > 0 && present.every((value) => typeof value === "number") ? "numeric" : "categorical",
      null_rate: draft.sample_rows.length > 0 ? 1 - present.length / draft.sample_rows.length : 0,
      cardinality,
      pii_kind: piiKind,
      pii_masked: piiKind !== null,
      lever_candidate: piiKind === null && cardinality >= 2 && cardinality <= 8 && cardinality < present.length,
      description: draft.columns[name] ?? "",
    };
  });
}

export function classesFromRows(rows: readonly Row[], column: string): ClassRow[] {
  const names = new Set<string>();
  for (const row of rows) {
    const value = row[column];
    if (typeof value === "string" && value !== "") names.add(value);
  }
  return [...names].slice(0, MAX_CLASSES).map((name, at) => ({ id: at + 1, name, meaning: "", safe: false }));
}

/** Makes `column` the target: levers and value column that clash are dropped, classes and tags are read off the rows again. */
function retarget(draft: Draft, column: string): Draft {
  const listed = draft.kind === "table" ? (draft.columns.find((item) => item.name === column)?.values ?? []) : [];
  const fromFile = listed.slice(0, MAX_CLASSES).map((value, at) => ({ id: at + 1, name: String(value), meaning: "", safe: false }));
  const classes = fromFile.length > 0 ? fromFile : draft.classesTouched ? draft.classes : classesFromRows(draft.rows, column);
  const ids = new Map(classes.map((item) => [item.name, item.id] as const));
  const tags: Record<number, number> = {};
  draft.rows.forEach((row, at) => {
    const value = row[column];
    const id = typeof value === "string" || typeof value === "number" ? ids.get(String(value)) : undefined;
    if (id !== undefined) tags[at] = id;
  });
  const levers = Object.fromEntries(Object.entries(draft.levers).filter(([name]) => name !== column));
  return { ...draft, target: column, valueColumn: draft.valueColumn === column ? null : draft.valueColumn, levers, classes, tags };
}

export function fromIngest(response: IngestResponse, file: File): Draft | null {
  if (response.kind === "table") {
    const profile = response.schema_profile;
    if (!profile) return null;
    return { ...EMPTY, kind: "table", file, fileName: file.name, rowCount: profile.row_count, columns: profile.columns, rows: response.sample_rows ?? [] };
  }
  const draft = response.draft;
  if (!draft) return null;
  const classes = Object.entries(draft.class_descriptions)
    .slice(0, MAX_CLASSES)
    .map(([name, meaning], at) => ({ id: at + 1, name, meaning, safe: false }));
  const columns = columnsFromDraft(draft);
  const base: Draft = {
    ...EMPTY,
    kind: "image",
    fileName: file.name,
    rowCount: draft.sample_rows.length,
    columns,
    rows: draft.sample_rows,
    draft,
    classes,
    classesTouched: classes.length > 0,
    policy: draft.natural_language_policy,
  };
  return draft.target_column && columns.some((column) => column.name === draft.target_column) ? retarget(base, draft.target_column) : base;
}

export function leverValues(rows: readonly Row[], column: string): Cell[] {
  const seen = new Set<string>();
  const values: Cell[] = [];
  for (const row of rows) {
    const value = row[column];
    if ((typeof value === "string" || typeof value === "number") && value !== "" && !seen.has(String(value))) {
      seen.add(String(value));
      values.push(value);
    }
  }
  return values;
}

/** A typed option value: a number for a numeric column, text otherwise; null when it cannot be one. */
export function parseOption(kind: ColumnKind, text: string): Cell | null {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  if (kind !== "numeric") return trimmed;
  const number = Number(trimmed);
  return Number.isFinite(number) ? number : null;
}

export type Action =
  | { type: "loaded"; draft: Draft }
  | { type: "target"; column: string }
  | { type: "value"; column: string }
  | { type: "lever"; column: string }
  | { type: "cost"; column: string; value: Cell; text: string }
  | { type: "option"; column: string; value: Cell }
  | { type: "class"; id: number; patch: Partial<Omit<ClassRow, "id">> }
  | { type: "addClass" }
  | { type: "removeClass"; id: number }
  | { type: "tag"; row: number; classId: number | null }
  | { type: "name"; text: string }
  | { type: "policy"; text: string };

export function reduce(state: Draft, action: Action): Draft {
  switch (action.type) {
    case "loaded":
      return action.draft;
    case "target":
      return retarget(state, action.column);
    case "value":
      return { ...state, valueColumn: action.column };
    case "lever": {
      if (action.column in state.levers) return { ...state, levers: Object.fromEntries(Object.entries(state.levers).filter(([name]) => name !== action.column)) };
      const column = state.columns.find((item) => item.name === action.column);
      if (!column?.lever_candidate || action.column === state.target || Object.keys(state.levers).length >= MAX_LEVERS) return state;
      const listed = column.values ?? [];
      const options = (listed.length > 0 ? listed : leverValues(state.rows, action.column)).map((value) => ({ value, cost: "" }));
      return { ...state, levers: { ...state.levers, [action.column]: options } };
    }
    case "cost":
      return {
        ...state,
        levers: {
          ...state.levers,
          [action.column]: (state.levers[action.column] ?? []).map((option) => (option.value === action.value ? { ...option, cost: action.text } : option)),
        },
      };
    case "option": {
      const options = state.levers[action.column];
      if (!options || options.some((option) => String(option.value) === String(action.value))) return state;
      return { ...state, levers: { ...state.levers, [action.column]: [...options, { value: action.value, cost: "" }] } };
    }
    case "class":
      return { ...state, classesTouched: true, classes: state.classes.map((item) => (item.id === action.id ? { ...item, ...action.patch } : item)) };
    case "addClass": {
      if (state.classes.length >= MAX_CLASSES) return state;
      const id = Math.max(0, ...state.classes.map((item) => item.id)) + 1;
      return { ...state, classesTouched: true, classes: [...state.classes, { id, name: "", meaning: "", safe: false }] };
    }
    case "removeClass":
      return {
        ...state,
        classesTouched: true,
        classes: state.classes.filter((item) => item.id !== action.id),
        tags: Object.fromEntries(Object.entries(state.tags).filter(([, id]) => id !== action.id)),
      };
    case "tag": {
      const tags = { ...state.tags };
      if (action.classId === null) delete tags[action.row];
      else tags[action.row] = action.classId;
      return { ...state, tags };
    }
    case "name":
      return { ...state, name: action.text };
    case "policy":
      return { ...state, policy: action.text };
  }
}

export const slugify = (name: string): string =>
  name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .slice(0, 40)
    .replace(/^_+|_+$/g, "");

/** Blank means free. */
export const costOf = (text: string): number | null => (text.trim() === "" ? 0 : parseMoney(text));

/** The first thing wrong with the schema step, in the API's own terms, or null. */
export function checkSchema(draft: Draft): string | null {
  if (!draft.target) return "Choose the target column.";
  const value = draft.columns.find((column) => column.name === draft.valueColumn);
  if (!value) return "Choose the value-at-risk column.";
  if (value.kind !== "numeric") return "The value-at-risk column must be numeric.";
  const levers = Object.entries(draft.levers);
  if (levers.length < MIN_LEVERS) return `Mark at least ${MIN_LEVERS} lever column.`;
  for (const [column, options] of levers) {
    if (options.length < MIN_LEVER_OPTIONS) return `Lever ${column} needs at least ${MIN_LEVER_OPTIONS} options.`;
    const bad = options.find((option) => costOf(option.cost) === null);
    if (bad) return `Check the unit cost of ${column} ${bad.value}.`;
  }
  return null;
}

/** True when the file itself names the classes (the profiler listed the target column's values): then only their meaning and safety are edited. */
export const classNamesFromFile = (draft: Draft): boolean =>
  draft.kind === "table" && (draft.columns.find((item) => item.name === draft.target)?.values ?? []).length > 0;

export const tagged = (draft: Draft): number => Object.keys(draft.tags).length;

/** The first thing wrong before Launch, or null. `taken` are the slugs that already exist. */
export function checkLaunch(draft: Draft, taken: readonly string[]): string | null {
  const name = draft.name.trim();
  if (!name) return "Name the workspace.";
  if (name.length > NAME_MAX) return `The name can be at most ${NAME_MAX} characters.`;
  const slug = slugify(name);
  if (!SLUG.test(slug)) return "Start the name with a letter and use at least three letters or digits.";
  if (taken.includes(slug)) return "A workspace with this name already exists. Choose another name.";
  const names = draft.classes.map((item) => item.name.trim());
  if (draft.classes.length < MIN_CLASSES) return `Describe at least ${MIN_CLASSES} classes.`;
  if (names.some((item) => item === "")) return "Give every class a name.";
  if (new Set(names).size !== names.length) return "Class names must be different.";
  if (!draft.classes.some((item) => item.safe)) return "Mark at least one class as safe.";
  if (draft.kind === "image") {
    const count = tagged(draft);
    if (count < MIN_ANCHORS) return `Tag at least ${MIN_ANCHORS} rows with a class.`;
    if (count > MAX_ANCHORS) return `Tag at most ${MAX_ANCHORS} rows.`;
  }
  if (!draft.policy.trim()) return "Write the policy.";
  return null;
}

/** The body of createWorkspace. A table travels as the original file; an image draft travels as its tagged sample rows. */
export function buildCreate(draft: Draft) {
  const target = draft.target ?? "";
  const names = new Map(draft.classes.map((item) => [item.id, item.name.trim()] as const));
  const config = {
    slug: slugify(draft.name),
    name: draft.name.trim(),
    target_column: target,
    value_at_risk_column: draft.valueColumn ?? "",
    natural_language_policy: draft.policy.trim(),
    class_descriptions: Object.fromEntries(draft.classes.map((item) => [item.name.trim(), item.meaning.trim()])),
    safe_classes: draft.classes.filter((item) => item.safe).map((item) => item.name.trim()),
    column_descriptions: Object.fromEntries(draft.columns.filter((column) => column.description).map((column) => [column.name, column.description])),
    controllable_levers: Object.entries(draft.levers).map(([column, options]) => ({
      column,
      options: options.map((option) => ({ value: option.value, direct_cost_usd: costOf(option.cost) ?? 0, friction_rate: 0, constraint_expr: "True" })),
    })),
    rows:
      draft.kind === "image"
        ? draft.rows.map((row, at) => ({ ...row, [target]: names.get(draft.tags[at] ?? -1) ?? null }))
        : undefined,
  };
  return { config, file: draft.kind === "table" ? (draft.file ?? undefined) : undefined };
}

/** Where a failed Launch belongs: the name field, the schema step, or the button. */
export function errorHome(error: { status: number; detail: string }): "name" | "schema" | "launch" {
  if (error.status === 409 || /^(slug|name)\b/.test(error.detail)) return "name";
  if (/\b(column|lever|constraint)/i.test(error.detail)) return "schema";
  return "launch";
}

export const cellText = (value: unknown): string =>
  value === null || value === undefined || value === "" ? "—" : typeof value === "object" ? JSON.stringify(value) : String(value);

/** The colour each named class will wear on the workspace: safe classes grey, the others in the order they are listed. */
export function classColours(draft: Pick<Draft, "classes">): (name: string) => SeriesKey {
  const named = draft.classes.filter((item) => item.name.trim() !== "");
  const identity = classIdentity(
    named.map((item) => item.name.trim()),
    named.filter((item) => item.safe).map((item) => item.name.trim()),
  );
  return (name) => classToken(identity, name.trim());
}

/** Sample rows per class, read off the target column: the rows that become anchors. */
export function sampleBalance(draft: Pick<Draft, "classes" | "rows" | "target">): Segment[] {
  const colour = classColours(draft);
  const counts = new Map<string, number>();
  for (const row of draft.rows) {
    const value = draft.target === null ? undefined : row[draft.target];
    if (typeof value === "string" || typeof value === "number") counts.set(String(value), (counts.get(String(value)) ?? 0) + 1);
  }
  return draft.classes
    .filter((item) => item.name.trim() !== "")
    .map((item) => {
      const count = counts.get(item.name.trim()) ?? 0;
      return { key: String(item.id), label: item.name.trim(), value: count, token: colour(item.name), text: integer(count) };
    });
}
