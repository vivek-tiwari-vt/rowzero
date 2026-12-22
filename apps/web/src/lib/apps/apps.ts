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

const COMPOSIO = "Whoever runs this installation would connect it with a Composio key. Sending through it is not built yet, so nothing leaves.";

const INFO: Record<string, Info> = {
  practice_orders: { name: "Practice order book", may: "Change an order in the practice book built into the demo." },
  order_sheet: { name: "Order sheet", may: "Add a row to the team's order sheet.", connect: COMPOSIO },
  todo_list: { name: "To-do list", may: "Add a task to the team's to-do list.", connect: COMPOSIO },
  calendar: { name: "Calendar", may: "Put a reminder in the team's calendar.", connect: COMPOSIO },
  chat: { name: "Team chat", may: "Post a message in the team's chat.", connect: COMPOSIO },
  nvidia_tabular: { name: "NVIDIA tabular model", may: "Read one order's values and say how likely each problem is.", connect: "Whoever runs this installation starts the model worker." },
  token_factory: { name: "Nebius Token Factory", may: "Run the AI that reads and writes, for explanations and screens.", connect: "Whoever runs this installation adds a Token Factory key." },
  decision_model: { name: "NVIDIA decision model", may: "Give a second opinion on the fix we suggest. It could never start one.", connect: "It needs an NVIDIA GPU, and is not built yet." },
  object_store: { name: "File storage", may: "Keep what the model learned, so a restart loses nothing.", connect: "Whoever runs this installation sets up a storage bucket on the model worker." },
  tracing_export: { name: "Nebius Tracing", may: "Receive a copy of the timed steps.", connect: "It needs Nebius Tracing, and is not built yet." },
  web_research: { name: "Web research with Tavily", may: "Look things up on the web while an order is looked into.", connect: "It needs a Tavily key, and is not built yet." },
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

export const STATE_WORDS = { ready: "Connected", off: "Switched off", needs_key: "Not connected", failing: "Failing" } as const;

export const DELIVERY_WORDS: Record<Delivery["status"], string> = {
  waiting: "Waiting to be sent",
  sent: "Sent",
  failed: "Did not arrive",
  unsure: "We do not know if it arrived",
  not_connected: "Not sent: not connected",
};

/** Only what a person may send again; `unsure` may then arrive twice. */
export const canRetry = (status: Delivery["status"]): boolean => status === "failed" || status === "unsure";

/** The apps a fix is sent to are the ones a visitor may switch. */
export const senders = (apps: readonly ConnectedApp[]) => apps.filter((app) => app.can_switch);

export function sendFinding(apps: readonly ConnectedApp[]): string {
  const all = senders(apps);
  const ready = all.filter((app) => app.state === "ready");
  const missing = all.filter((app) => app.state === "needs_key").length;
  const reach = ready.length === 0 ? "A started fix reaches no app now" : ready.length === 1 ? `A started fix reaches only the ${appInfo(ready[0].app).name.toLowerCase()}` : `A started fix reaches ${ready.length} apps`;
  return missing ? `${reach}; ${missing} ${missing === 1 ? "is" : "are"} not connected` : reach;
}

/** GraphBox prints a word for each of these; the app's own state is said in the note under it. */
const NODE_STATE = { ready: "done", off: "skipped", needs_key: "waiting", failing: "failed" } as const;

/**
 * Orders, the model, then every app a fix can go to. Dots travel to the model while orders arrive, and on to an app
 * only when the newest order really started a fix (`isSending`).
 */
export function orderGraph(apps: readonly ConnectedApp[], isRunning: boolean, isSending: boolean, orders: string): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const model = apps.find((app) => app.app === "nvidia_tabular");
  const out = senders(apps);
  const middle = Math.floor(Math.max(0, out.length - 1) / 2);
  const isBusy = (app: ConnectedApp) => isRunning && app.state === "ready" && (app === model || isSending);
  const node = (app: ConnectedApp, column: number, row: number): GraphNode => ({
    id: app.app,
    label: appInfo(app.app).name,
    note: STATE_WORDS[app.state],
    column,
    row,
    state: isBusy(app) ? "running" : NODE_STATE[app.state],
  });
  const from = model ? model.app : "orders";
  return {
    nodes: [
      { id: "orders", label: capital(orders), note: isRunning ? "Arriving" : "Paused", column: 0, row: middle, state: isRunning ? "running" : "waiting" },
      ...(model ? [node(model, 1, middle)] : []),
      ...out.map((app, row) => node(app, model ? 2 : 1, row)),
    ],
    edges: [
      ...(model ? [{ source: "orders", target: model.app, isBusy: isBusy(model) }] : []),
      ...out.map((app) => ({ source: from, target: app.app, isBusy: isBusy(app) })),
    ],
  };
}
