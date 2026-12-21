/** Local-storage key and value that record the tour was ended. */
export const GUIDE_KEY = "rowzero.guide";
export const GUIDE_SEEN = "seen";

export type GuideRoute = "/" | "/arena" | "/connect" | "/finops";

interface GuideStep {
  id: string;
  route: GuideRoute;
  title: string;
  body: string;
  /** Whether a component marks itself with `useGuideMark(id)` for this step. */
  target: boolean;
}

export const GUIDE_STEPS = [
  {
    id: "welcome",
    route: "/",
    title: "RowZero in one minute",
    body: "RowZero reads each new row of business data, says which rows are risky, and prices what to do about them. It learns from a handful of labelled example rows, not months of training data. This tour points at each part of the screen.",
    target: false,
  },
  {
    id: "workspace",
    route: "/",
    title: "Six sample businesses",
    body: "A workspace is one business with its own data and rules: card checkout, hospital readmissions, cold-chain shipments and more. The data is synthetic, made for this demo. Switch here and every screen follows.",
    target: true,
  },
  {
    id: "stream",
    route: "/",
    title: "Rows arrive live",
    body: "Play sends the next rows through the model, about one a second. Inject drift burst sends five rows of a pattern the examples never covered. Reset clears the stream and starts again.",
    target: true,
  },
  {
    id: "overview",
    route: "/",
    title: "The running totals",
    body: "Rows scored, rows at risk, actions executed and net value saved, for this workspace since its last reset. Beside them, a risk map, a class ribbon and a value at risk chart show the recent rows.",
    target: true,
  },
  {
    id: "grid",
    route: "/",
    title: "One row, one decision",
    body: "Each line is one incoming record with the predicted class, the model's confidence, and a score for how unlike the examples the row is. The model is NVIDIA KumoTabular, running on CPU in this demo.",
    target: true,
  },
  {
    id: "inspector",
    route: "/",
    title: "Why, and what to do",
    body: "For the selected row: the value at risk, the action RowZero recommends with its expected gain in dollars, and a what-if panel that re-prices the options as you change them. The Forensics tab writes a brief whose every number is re-checked with a read-only query; it needs a Nebius API key.",
    target: true,
  },
  {
    id: "anchors",
    route: "/",
    title: "The examples and the rules",
    body: "The model's only training is this short list of labelled example rows, plus a policy written in plain words. Override a decision in the inspector and teach it, and it becomes a new example; the rows after it are scored with it.",
    target: true,
  },
  {
    id: "bell",
    route: "/",
    title: "What needs you",
    body: "The bell collects rows that need review, actions that ran, and system events. New risk and done ones also appear for a few seconds in the corner.",
    target: true,
  },
  {
    id: "arena",
    route: "/arena",
    title: "The head-to-head",
    body: "The Arena scores the same held-out rows three ways: XGBoost trained on the examples alone, a language model given the examples as CSV (it needs a Nebius API key), and RowZero. Choose how many examples each gets and run it. Finished runs are kept.",
    target: true,
  },
  {
    id: "finops",
    route: "/finops",
    title: "What it costs to run",
    body: "The engine and hardware that scored the rows, the latency of recent rows, and the cost per 10,000 decisions at the hourly prices you enter. The drill makes the worker save its state, drop it and reload it, and times the recovery.",
    target: true,
  },
  {
    id: "connect",
    route: "/connect",
    title: "Bring your own table",
    body: "Upload a CSV or Parquet file, confirm the columns, label a few example rows, and a new workspace starts scoring. Nothing is trained.",
    target: true,
  },
  {
    id: "done",
    route: "/",
    title: "That is the tour",
    body: "Press Play and the charts fill in as rows are scored. Open the guide again from the top bar whenever you like.",
    target: false,
  },
] as const satisfies readonly GuideStep[];

export type GuideStepId = (typeof GUIDE_STEPS)[number]["id"];

export const LAST_STEP = GUIDE_STEPS.length - 1;

/** The nearest valid step index to `index`. */
export const clampStep = (index: number) => Math.min(LAST_STEP, Math.max(0, index));

/** One step forward or back (`delta` is 1 or -1), never past either end. */
export const moveStep = (index: number, delta: number) => clampStep(index + delta);

/** The tour opens on a first visit (nothing stored) and whenever the URL carries `?guide=1`. */
export const shouldOpen = (stored: string | null, param: string | null) => param === "1" || stored !== GUIDE_SEEN;
