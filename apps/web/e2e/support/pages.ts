/** The rows of docs/03 1.1. */
export type Kind = "overview" | "build" | "table" | "decision" | "public";

export interface Walked {
  path: string;
  /** Which row of the density table holds it; none for pages the table does not name. */
  kind?: Kind;
  /** The answer the page itself is expected to have. */
  status?: number;
}

const INDUSTRIES = ["fintech_checkout", "supply_chain_tariff", "clinical_readmission", "saas_churn_guard", "nebius_gpu_finops", "cnc_yield_guard"];

export const PAGES: readonly Walked[] = [
  { path: "/app", kind: "overview" },
  { path: "/app/inbox", kind: "decision" },
  { path: "/app/orders", kind: "table" },
  { path: "/app/results", kind: "overview" },
  { path: "/app/ask" },
  { path: "/app/automations", kind: "decision" },
  { path: "/app/models", kind: "overview" },
  { path: "/app/own-ai", kind: "build" },
  { path: "/app/apps" },
  { path: "/app/add" },
  { path: "/app/proof" },
  { path: "/app/record", kind: "overview" },
  { path: "/app/team" },
  { path: "/app/account" },
  { path: "/", kind: "public" },
  { path: "/watch", kind: "decision" },
  { path: "/how-it-works", kind: "public" },
  { path: "/help", kind: "public" },
  { path: "/status", kind: "public" },
  { path: "/privacy", kind: "public" },
  { path: "/developers", kind: "public" },
  { path: "/changes", kind: "public" },
  ...INDUSTRIES.map((slug): Walked => ({ path: `/for/${slug}`, kind: "public" })),
  { path: "/signin" },
  { path: "/signup" },
  { path: "/no-such-page", status: 404 },
];
