/** Every page of the app, by the groups, names and questions of docs/03 3.1. */

export type PageGroup = "Work" | "Automate" | "Trust" | "Account";

export interface Page {
  group: PageGroup;
  path: string;
  name: string;
  /** A name that fits on one line of the phone bar; the full one stays the accessible name. */
  short?: string;
  question: string;
  /** Rows of a name and its buttons: the column is narrower. */
  narrow?: true;
  /** The screen that still does this job until the page is built. */
  old?: string;
}

export const PAGES: readonly Page[] = [
  { group: "Work", path: "/app", name: "Home", question: "What needs me, and what happened?", old: "/" },
  { group: "Work", path: "/app/inbox", name: "Needs your OK", short: "Your OK", question: "What should I decide, and why?", old: "/" },
  { group: "Work", path: "/app/orders", name: "Orders", question: "What came in, what did it make of each one, and what if a value were different?", old: "/" },
  { group: "Work", path: "/app/results", name: "Results", question: "Is it paying off, and what keeps going wrong?" },
  { group: "Work", path: "/app/ask", name: "Ask for a screen", question: "Can it show me exactly what I want to see?" },
  { group: "Automate", path: "/app/automations", name: "Automations", question: "What may it do alone, and what does it do from start to finish?" },
  { group: "Automate", path: "/app/models", name: "Model workshop", question: "Can it learn from my data and get better by itself?" },
  { group: "Automate", path: "/app/own-ai", name: "Train your own AI", question: "Can it build me an AI of my own for one job, and what would that cost?" },
  { group: "Automate", path: "/app/apps", name: "Connected apps", question: "Where does it send work?" },
  { group: "Automate", path: "/app/add", name: "Add your data", question: "Can I try it on my own table?", old: "/connect" },
  { group: "Trust", path: "/app/proof", name: "Does it work?", question: "Is it better than the usual tools, and where is it not?", old: "/arena" },
  { group: "Trust", path: "/app/record", name: "Behind the scenes", question: "What did it do, step by step, and is everything running?", old: "/finops" },
  { group: "Account", path: "/app/team", name: "Team and roles", question: "Who can do what?", narrow: true },
  { group: "Account", path: "/app/account", name: "Your account", question: "My details, sessions, notifications", narrow: true },
];

export function pageAt(path: string): Page {
  const page = PAGES.find((candidate) => candidate.path === path);
  if (!page) throw new Error(`No page at ${path}.`);
  return page;
}

/** The orders page is named for what the business calls them: patients, jobs, shipments. */
export const pageName = (page: Page, many: string | null): string =>
  page.path === "/app/orders" && many ? many.charAt(0).toUpperCase() + many.slice(1) : page.name;

export const isNarrowPage = (path: string): boolean => PAGES.some((page) => page.path === path && page.narrow);

/** A link inside the app keeps the chosen business. */
export const withBusiness = (path: string, slug: string | null): string => (slug ? `${path}${path.includes("?") ? "&" : "?"}ws=${encodeURIComponent(slug)}` : path);
