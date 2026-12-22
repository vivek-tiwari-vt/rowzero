import type { ConnectedApp, Delivery } from "../api/types.ts";
import type { GraphEdge, GraphNode } from "../charts.ts";
import { capital, spaced } from "../labels/text.ts";

interface Info {
  name: string;
  /** What it may do. */
  may: string;
  /** Who can connect it, and how, when it is not connected. */
  connect?: string;
}

const COMPOSIO = "Whoever runs this installation adds a Composio key, connects one account and says where its messages go.";

const INFO: Record<string, Info> = {
  practice_orders: { name: "Practice order book", may: "Change the order a fix is about." },
  order_sheet: { name: "Order sheet", may: "Add a row to the team's order sheet.", connect: COMPOSIO },
  todo_list: { name: "To-do list", may: "Add a task to the team's to-do list.", connect: COMPOSIO },
  calendar: { name: "Calendar", may: "Put a reminder in the team's calendar.", connect: COMPOSIO },
  chat: { name: "Team chat", may: "Post a message in the team's chat.", connect: COMPOSIO },
  nvidia_tabular: { name: "NVIDIA tabular model", may: "Read one order's values and say how likely each problem is.", connect: "Whoever runs this installation starts the model worker." },
  token_factory: { name: "Nebius Token Factory", may: "Run the AI that reads and writes, for explanations and screens.", connect: "Whoever runs this installation adds a Token Factory key." },
  decision_model: { name: "NVIDIA decision model", may: "Give a second opinion on the fix we suggest. It could never start one.", connect: "It needs an NVIDIA GPU, and is not built yet." },
  object_store: { name: "File storage", may: "Keep what the model learned, so a restart loses nothing.", connect: "Whoever runs this installation sets up a storage bucket on the model worker." },
  tracing_export: { name: "Nebius Tracing", may: "Receive a copy of the timed steps.", connect: "Whoever runs this installation adds a Nebius Tracing key." },
  web_research: { name: "Web research with Tavily", may: "Read official sites once a day for news about your known problems. It only suggests.", connect: "Whoever runs this installation adds a Tavily key." },
  hugging_face: { name: "Hugging Face", may: "Read open models to start your own AI from." },
  nebius_gpu: { name: "Nebius GPU", may: "Train your own AI on a rented machine.", connect: "Whoever runs this installation sets a Nebius project." },
};

export const appInfo = (app: string): Info => INFO[app] ?? { name: capital(spaced(app)), may: "" };

export const GROUPS: ReadonlyArray<{ group: ConnectedApp["group"]; title: string; line: string }> = [
  { group: "think", title: "It thinks with", line: "What judges an order and writes about it." },
  { group: "act", title: "It acts through", line: "Where a started fix is sent." },
  { group: "record", title: "It remembers in", line: "Where what happened is kept." },
  { group: "learn", title: "It learns with", line: "What helps it get better." },
];

/** The flow card's plot: five apps in tight boxes (`lib/layout/graph.ts`), measured before the apps are known. */
export const FLOW_HEIGHT = 368;

export const STATE_WORDS = { ready: "Connected", off: "Switched off", needs_key: "Not connected", failing: "Failing", stand_in: "A stand-in is running" } as const;

const CONNECTED_FIRST: readonly ConnectedApp["state"][] = ["failing", "ready", "off", "stand_in", "needs_key"];
/** The page shows this many cards until it is opened. */
const CARDS_SHOWN = 6;

/** What is failing, then what is connected, comes first; within a state the server's order stays. */
export const connectedFirst = (apps: readonly ConnectedApp[]): ConnectedApp[] => [...apps].sort((a, b) => CONNECTED_FIRST.indexOf(a.state) - CONNECTED_FIRST.indexOf(b.state));

/** The order the page was opened with, so no card moves or folds away under a switch; a new app comes last. */
export function inOrder(apps: readonly ConnectedApp[], ids: readonly string[]): ConnectedApp[] {
  const at = (app: ConnectedApp) => (ids.includes(app.app) ? ids.indexOf(app.app) : ids.length);
  return [...apps].sort((a, b) => at(a) - at(b));
}

export const shownApps = (apps: readonly ConnectedApp[], isOpen: boolean): ConnectedApp[] => apps.slice(0, isOpen ? undefined : CARDS_SHOWN);

/** Steps for connecting help only where the server says that is what is missing. */
export const offersConnect = (app: Pick<ConnectedApp, "app" | "state" | "detail">): boolean =>
  app.state === "needs_key" && appInfo(app.app).connect !== undefined && app.detail.startsWith("Not connected");

/** The server's sentence without what the state word above it already says; null when nothing is left. */
export function cardDetail({ state, detail }: Pick<ConnectedApp, "state" | "detail">): string | null {
  const rest = state === "needs_key" ? capital(detail.replace(/^Not connected: /, "")) : detail;
  return rest === STATE_WORDS[state] ? null : rest;
}

/** The one button of a card, which opens all the side panel holds; null when it holds nothing. */
export function panelLabel(app: Pick<ConnectedApp, "app" | "state" | "detail">, hasLast: boolean, hasText: boolean): string | null {
  const held = [hasLast ? "Last message" : null, hasText ? "Exact text it would get" : null, offersConnect(app) ? "How to connect" : null].filter((label) => label !== null);
  return held.length > 1 ? "Messages and set-up" : (held[0] ?? null);
}

export const DELIVERY_WORDS: Record<Delivery["status"], string> = {
  waiting: "Waiting to be sent",
  sent: "Sent",
  failed: "Did not arrive",
  unsure: "We do not know if it arrived",
  not_connected: "Not sent: not connected",
  not_sent: "Not sent: held back",
};

/** Only what a person may send again; `unsure` may then arrive twice. */
export const canRetry = (status: Delivery["status"]): boolean => status === "failed" || status === "unsure";

/** What the apps answered to one order, for a line under it. */
export function sentAnswer(deliveries: readonly Pick<Delivery, "app" | "status">[]): string {
  const asked = deliveries.filter((one) => one.status !== "not_connected");
  if (asked.length) return asked.map((one) => `${appInfo(one.app).name}: ${DELIVERY_WORDS[one.status].toLowerCase()}`).join(". ");
  return deliveries.length ? "Not sent: no app for it is connected" : "Nothing was sent to an app";
}

/** Whether what is known may still change without a line that rings the bell: it is on its way, or may be sent again. */
export const isUnsettled = (deliveries: readonly Pick<Delivery, "status" | "decision_id">[], ids: readonly string[]): boolean =>
  deliveries.some((one) => (one.status === "waiting" || one.status === "unsure") && ids.includes(one.decision_id));

/** `GET …/deliveries` gives the newest so many only. */
const DELIVERIES_SHOWN = 100;

/** `sentAnswer` for one order; null when the order may be older than the list reaches, which proves nothing. */
export function answerFor(deliveries: readonly Pick<Delivery, "app" | "status" | "decision_id">[], decisionId: string): string | null {
  const mine = deliveries.filter((one) => one.decision_id === decisionId);
  return mine.length || deliveries.length < DELIVERIES_SHOWN ? sentAnswer(mine) : null;
}

/** The apps a fix is sent to are the ones a visitor may switch. */
export const senders = (apps: readonly ConnectedApp[]) => apps.filter((app) => app.can_switch);

const NUMBERS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];

export function sendFinding(apps: readonly ConnectedApp[]): string {
  const all = senders(apps);
  const ready = all.filter((app) => app.state === "ready");
  const missing = all.filter((app) => app.state === "needs_key").length;
  const reach = ready.length === 0 ? "Fixes reach no app now" : ready.length === 1 ? `Fixes reach only the ${appInfo(ready[0].app).name.toLowerCase()}` : `Fixes reach ${ready.length} apps`;
  if (!missing) return reach;
  const other = ready.length ? "other " : "";
  return `${reach}. ${NUMBERS[missing] ?? missing} ${other}${missing === 1 ? "app is" : "apps are"} not connected yet`;
}

/** The icon of a box; its word is the app's own state. A stand-in never gets the tick of a connected part. */
const NODE_STATE = { ready: "done", off: "skipped", needs_key: "waiting", failing: "failed", stand_in: "waiting" } as const;

/** Another site's or app's address, as a link only when it is a web page: never `javascript:` or the like. */
export const webUrl = (url: string | null | undefined): string | undefined => (url && /^https?:\/\//i.test(url) ? url : undefined);

/**
 * Orders, the model, then every app a fix can go to. Dots travel to the model while orders arrive, and on to an app
 * only when the newest order really started a fix (`isSending`).
 */
export function orderGraph(apps: readonly ConnectedApp[], isRunning: boolean, isSending: boolean, orders: string): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const model = apps.find((app) => app.app === "nvidia_tabular");
  const out = senders(apps);
  const middle = Math.floor(Math.max(0, out.length - 1) / 2);
  const isBusy = (app: ConnectedApp) => isRunning && (app === model ? app.state === "ready" || app.state === "stand_in" : app.state === "ready" && isSending);
  const node = (app: ConnectedApp, column: number, row: number): GraphNode => ({
    id: app.app,
    // While a stand-in answers, NVIDIA's name is not shown as a working part.
    label: app.state === "stand_in" ? "Simple stand-in" : appInfo(app.app).name,
    word: app.state === "stand_in" ? "Not the NVIDIA model" : STATE_WORDS[app.state],
    column,
    row,
    state: isBusy(app) ? "running" : NODE_STATE[app.state],
  });
  const from = model ? model.app : "orders";
  return {
    nodes: [
      { id: "orders", label: capital(orders), word: isRunning ? "Arriving" : "Paused", column: 0, row: middle, state: isRunning ? "running" : "waiting" },
      ...(model ? [node(model, 1, middle)] : []),
      ...out.map((app, row) => node(app, model ? 2 : 1, row)),
    ],
    edges: [
      ...(model ? [{ source: "orders", target: model.app, isBusy: isBusy(model) }] : []),
      ...out.map((app) => ({ source: from, target: app.app, isBusy: isBusy(app) })),
    ],
  };
}
