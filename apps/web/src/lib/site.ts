/** Every public page, its title and its description, and the words more than one of them uses. */
import type { ConnectedApp, Decision, Delivery } from "./api/types.ts";
import { appInfo, DELIVERY_WORDS, STATE_WORDS } from "./apps/apps.ts";
import { certainty, outcomeText, wordsFor } from "./labels/index.ts";
import { APP_STATE } from "./orders/waiting.ts";
import { ROLE_MAY, ROLE_NAMES } from "./roles.ts";

export interface SitePage {
  path: string;
  /** Its name in the header, the footer and the browser tab. */
  name: string;
  description: string;
}

export const SITE_PAGES: readonly SitePage[] = [
  { path: "/", name: "Front page", description: "It spots orders about to go wrong, prices each fix, and starts the best one." },
  { path: "/watch", name: "Watch it work", description: "One order through five steps, live. It stops and waits for your yes." },
  { path: "/how-it-works", name: "How it works", description: "The five steps an order goes through, and what it may do without asking." },
  { path: "/help", name: "Words explained", description: "The main words and every chart in RowZero, in plain English." },
  { path: "/status", name: "Is it running?", description: "Which parts are running now, and how they did over the last day." },
  { path: "/privacy", name: "Your data", description: "What is hidden, what is stored and what is sent out." },
  { path: "/developers", name: "For developers", description: "How to run RowZero, and every address of its API." },
  { path: "/changes", name: "What changed", description: "What was added to RowZero, by date." },
];

export function sitePage(path: string): SitePage {
  const page = SITE_PAGES.find((candidate) => candidate.path === path);
  if (!page) throw new Error(`No public page at ${path}.`);
  return page;
}

/** For `export const metadata`. The front page's title is the name itself. */
export function siteMetadata(path: string) {
  const { name, description } = sitePage(path);
  return { title: path === "/" ? { absolute: "RowZero: fix an order before it goes wrong" } : name, description };
}

/** The demo businesses with a page of their own, and the slug their label file and data go by. */
export const INDUSTRY_SLUGS = ["fintech_checkout", "supply_chain_tariff", "clinical_readmission", "saas_churn_guard", "nebius_gpu_finops", "cnc_yield_guard"] as const;

/** One sentence for each business's card: what it looks for. */
export const LOOKS_FOR: Record<(typeof INDUSTRY_SLUGS)[number], string> = {
  fintech_checkout: "Looks for stolen cards, strangers in a customer's account and fake accounts taking offers.",
  supply_chain_tariff: "Looks for shipments that customs may hold, that may spoil or that may miss their truck.",
  clinical_readmission: "Looks for patients who may have to come back to hospital soon after going home.",
  saas_churn_guard: "Looks for customers about to leave over errors or a competitor, or to pay for fewer people.",
  nebius_gpu_finops: "Looks for jobs that pay too much, use too big a chip or may miss their deadline.",
  cnc_yield_guard: "Looks for batches that may fail because of tiny cracks or sizes drifting with heat.",
};

/** The five steps of one order, for the path on the front page, "How it works" and "Watch it work". */
export const STEPS = [
  { id: "arrives", label: "It arrives", hint: "A new order comes in" },
  { id: "checked", label: "It gets checked", hint: "Is it likely to go wrong?" },
  { id: "priced", label: "Fixes get priced", hint: "What is each one worth?" },
  { id: "approved", label: "You approve", hint: "Then it starts the fix" },
  { id: "learns", label: "It learns", hint: "Was it right?" },
];

/** By the file of its component, so a test can tell that no chart is left out. */
export const CHARTS: Record<string, { name: string; reads: string }> = {
  FigureTile: { name: "Figure with a trend", reads: "A total, how it changed, and a small line showing where it has been." },
  Squares: { name: "100 squares", reads: "Out of 100 squares, the filled ones are the chance it gives an answer." },
  BarRows: { name: "Ranked bars", reads: "The longer the bar, the more. The coloured bar is the one the title talks about." },
  SplitBar: { name: "Split bars", reads: "Each bar is a whole cut into named parts. Bars share one scale, so a longer one holds more." },
  Waterfall: { name: "Money steps", reads: "Start at zero, add what is kept safe, take away what it costs, and the rest is the gain." },
  Slope: { name: "Before and after", reads: "Each line joins a value before a change to the value after it." },
  Strip: { name: "Position on a strip", reads: "The dot is this order on a line of all the others." },
  Flow: { name: "Flow", reads: "Read left to right. A thicker ribbon is more orders." },
  AreaTrend: { name: "Area over time", reads: "The height is the amount at each moment, oldest at the left." },
  StackedAreas: { name: "Stacked areas", reads: "Each band is one kind; together they make the whole." },
  LineTrend: { name: "Lines", reads: "Each line is one thing followed over time or over more examples." },
  LiveLine: { name: "Live line", reads: "Each step to the right is one order, in the order they came. The dot is the newest." },
  StepPath: { name: "Path of steps", reads: "Five steps from left to right. Small blocks travel only while orders are really being checked." },
  Treemap: { name: "Areas by size", reads: "A bigger area is more money at stake." },
  Bubbles: { name: "Bubbles", reads: "One dot for each order: further right is more likely to go wrong, higher is more money." },
  LimitDots: { name: "Dots with a limit you drag", reads: "Drag the line. Dots under it would start alone, the rest would wait for you." },
  Heatmap: { name: "Heat grid", reads: "The darker the box, the more. Read the row name, then the column name." },
  Histogram: { name: "Histogram", reads: "Each bar is how often a range of values happened." },
  MiniTrends: { name: "Small lines", reads: "One small line for each thing, all on one scale, so heights can be compared." },
  HonestyLine: { name: "Honesty line", reads: "When it says 80, is it right 80 times? A dot on the line is honest." },
  StepTimeline: { name: "Timeline of steps", reads: "One row for each step of one order; its length is the time it took." },
  UptimeBars: { name: "Up and down bars", reads: "One bar for each hour. A hollow bar was not checked, which is not the same as down." },
  EventStrip: { name: "Minute strip", reads: "What happened, placed at the time it happened." },
  DotMap: { name: "Map of dots", reads: "Dots near each other are orders that look alike." },
  ShapePair: { name: "Two shapes compared", reads: "Real rows against made-up rows, column by column." },
  ScoreLadder: { name: "Ladder of scores", reads: "Each model's score with its low and high end. The one in use is marked." },
  RangeBar: { name: "Range", reads: "A low, a likely and a high forecast on one line." },
  SpanRows: { name: "Costs by part", reads: "Each part from its low to its high amount, all on one scale from nothing." },
  SpendBar: { name: "Spending bar", reads: "Money used so far against its limit, which is the dark line." },
  FlowGraph: { name: "Connected boxes", reads: "Follow the lines from box to box. Each box says where it stands." },
  Ring: { name: "Ring", reads: "A share of a whole, in two or three parts." },
};

/** Only the meanings are written here; the words come from the maps the app reads. A new one without a meaning fails the type check. */
const OUTCOMES: Record<Decision["execution_status"], string> = {
  no_action: "Nothing looked wrong.",
  no_viable_action: "It may go wrong, and no fix was worth its cost.",
  shadow_logged: "It was only watching, so nothing was done.",
  awaiting_approval: "A fix waits for a yes or a no.",
  auto_executed: "The fix was started without asking. It does not say the order ended well.",
  approved: "A person said yes, and the fix was started.",
  declined: "A person said no, and nothing was sent.",
};
const APPS: Record<ConnectedApp["state"], string> = {
  ready: "The app can be reached.",
  off: "Someone switched it off, so nothing goes to it.",
  needs_key: "It has no key or connection yet, so nothing goes to it.",
  failing: "It is connected, and the last calls did not work.",
  stand_in: "A simple model answers in its place.",
};
const DELIVERIES: Record<Delivery["status"], string> = {
  waiting: "The message has not left yet.",
  sent: "The app took the message.",
  failed: "The app did not get it. A person may send it again.",
  unsure: "It may have arrived. It is never sent again by itself.",
  not_connected: "Nothing left, because the app is not connected.",
  not_sent: "Nothing left: the order was not the demo's own, or the limit for this app was reached.",
};

const entries = <K extends string>(meanings: Record<K, string>, word: (key: K) => string): [string, string][] => (Object.keys(meanings) as K[]).map((key) => [word(key), meanings[key]]);

export const TERMS: ReadonlyArray<readonly [string, string]> = [
  ["At stake", "The money on an order that may go wrong."],
  ["Chance it goes well", "How likely the order ends the way it should."],
  ["Problem", "What may go wrong with an order."],
  ["Fix", "Something that can be changed about an order to make trouble less likely."],
  ["Worth", "The expected gain of a fix: the money it is expected to keep safe, less what it costs. It is not money received."],
  [[0.5, 0.7, 0.9].map(certainty).join(", "), "How sure it is: under 60 in 100, from 60 to 85, and over 85."],
  ["How unusual", "How far an order is from what it has seen before, in five steps."],
  ["Example", "A row whose right answer a person has given. It learns from these."],
  ["Only watches, asks you first, acts alone up to $X", "The three ways it may be set to behave."],
  ["Final exam", "Rows kept aside and never learnt from, used to score it."],
  ["Score out of 100", "How well it names problems on the final exam. 100 is every one right."],
  ["Honesty", "When it says 80 in 100, is it right 80 times?"],
  ["The referee", "A check that stops a number that is not backed by a query."],
  ...entries(OUTCOMES, (status) => outcomeText(wordsFor("fintech_checkout"), status).word),
  [APP_STATE.ready, "The message an approved fix would send to this app."],
  ...entries(APPS, (state) => STATE_WORDS[state]),
  ...entries(DELIVERIES, (status) => DELIVERY_WORDS[status]),
  [appInfo("practice_orders").name, appInfo("practice_orders").may],
  ...entries(ROLE_MAY, (role) => ROLE_NAMES[role]),
];

export const CHANGES: ReadonlyArray<{ date: string; lines: readonly string[] }> = [
  {
    date: "22 December 2026",
    lines: [
      "Ask for a screen: build a chart from words, or open a ready-made screen.",
      "Train your own AI: gather examples, see the price, train it, let it sit an exam and open it to users.",
      "Model workshop: it trains several kinds of model on your orders, and the best one goes live in one click.",
      "Automations: how much it may do alone, your own rules, and whole jobs you can watch.",
      "The front page shows one real order being decided, and Watch it work takes it one step at a time.",
      "A search on Words explained and a filter on For developers.",
      "A public site, with a page where one order can be watched from start to finish.", "Behind the scenes and Connected apps.", "Orders and Needs your OK, with linked charts and one order explained and changed.",
    ],
  },
  {
    date: "21 December 2026",
    lines: ["Accounts, teams and roles.", "Approving starts the fix, with your limits and a stop switch.", "A record of every step, and the health of every part.", "Plain words for every problem, value and fix, and charts that explain themselves."],
  },
  { date: "20 December 2026", lines: ["First version: the orders, the priced fixes, the benchmark and upload of your own table."] },
];
