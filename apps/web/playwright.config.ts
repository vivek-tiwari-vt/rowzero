import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { defineConfig, devices, type PlaywrightTestConfig } from "@playwright/test";

// One folder per run for the database and what the walk collects. The workers inherit the variable.
process.env.E2E_RUN_DIR ??= mkdtempSync(path.join(tmpdir(), "rowzero-e2e-"));
const database = path.join(process.env.E2E_RUN_DIR, "e2e.db");

const external = process.env.E2E_BASE_URL;
const WEB = process.env.E2E_WEB_PORT ?? "3100";
const API = process.env.E2E_API_PORT ?? "8100";
const WORKER = process.env.E2E_WORKER_PORT ?? "8190";
const baseURL = external ?? `http://localhost:${WEB}`;
const MINUTE = 60_000;

const python = { stdout: "pipe", stderr: "pipe", reuseExistingServer: false, timeout: 5 * MINUTE } as const;
// Every browser arrives from the web server's one address, so the limits per address are raised.
const MANY = "100000";
// The API also reads the repository's .env; what is set here wins, so no key of this machine reaches a test.
const NO_KEYS = Object.fromEntries(
  [
    "NEBIUS_API_KEY", "NEBIUS_FAST_MODEL_ID", "NEBIUS_REASONING_MODEL_ID", "NEBIUS_PROJECT_ID", "NEBIUS_IAM_TOKEN",
    "NEBIUS_SERVICE_ACCOUNT_ID", "NEBIUS_PRIVATE_KEY_PATH", "NEBIUS_S3_SECRET", "NEBIUS_TRACING_KEY", "SECRETS_KEY",
    "COMPOSIO_API_KEY", "TAVILY_API_KEY", "ORDER_SHEET_ID", "TODO_REPO", "CALENDAR_ID", "CHAT_CHANNEL", "WORKER_TOKEN",
    "GPU_WORKER_FALLBACK_URL",
  ].map((name) => [name, ""]),
);

type WebServer = Exclude<PlaywrightTestConfig["webServer"], undefined | unknown[]>;

const servers: WebServer[] = [
  {
    ...python,
    name: "gpu worker",
    command: `uv run --python 3.12 --with-requirements requirements.txt uvicorn server:app --port ${WORKER} --timeout-keep-alive 3600`,
    cwd: "../../services/gpu_worker",
    url: `http://localhost:${WORKER}/health`,
    env: { S3_ENDPOINT_URL: "", GPU_EXECUTION_BACKEND: "auto", WORKER_TOKEN: "" },
  },
  {
    ...python,
    name: "api",
    command: `uv run --python 3.12 --extra dev uvicorn app.main:app --port ${API} --timeout-keep-alive 3600`,
    cwd: "../api",
    url: `http://localhost:${API}/api/v1/health`,
    env: {
      ...NO_KEYS,
      BUNDLED_DEMO_SORTER: "true",
      DATABASE_URL: `sqlite+aiosqlite:///${database}`,
      GPU_WORKER_URL: `http://localhost:${WORKER}`,
      CORS_ORIGINS: baseURL,
      RATE_LIMIT_SCORES_PER_15M: MANY,
      RATE_LIMIT_FORENSICS_PER_15M: MANY,
      RATE_LIMIT_AUTH_PER_15M: MANY,
      NEW_BUSINESSES_PER_DAY: MANY,
    },
  },
  {
    name: "web",
    command: `npm run build && npx next start --port ${WEB}`,
    url: baseURL,
    stdout: "pipe",
    stderr: "pipe",
    reuseExistingServer: false,
    timeout: 10 * MINUTE,
    env: {
      NODE_ENV: "production",
      NEXT_TELEMETRY_DISABLED: "1",
      NEXT_DIST_DIR: ".next-e2e",
      NEXT_PUBLIC_API_BASE_URL: "/api/v1",
      API_PROXY_TARGET: `http://localhost:${API}`,
      SITE_URL: baseURL,
    },
  },
];

const desktop = { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } };
const phone = { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
/** These only read what the walk collected. */
const JUDGES = /(checks|axe|finish|density)\.spec\.ts/;

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: false,
  workers: 2,
  retries: 0,
  timeout: 2 * MINUTE,
  expect: { timeout: 15_000 },
  reporter: "list",
  webServer: external ? undefined : servers,
  use: {
    baseURL,
    reducedMotion: "reduce",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    // One load per page, theme and size; the judges share what it collects.
    { name: "walk", testMatch: /walk\.setup\.ts/, fullyParallel: true, use: desktop },
    { name: "judge", testMatch: JUDGES, dependencies: ["walk"], use: desktop },
    { name: "desktop", testIgnore: JUDGES, use: desktop },
    { name: "phone", testIgnore: [JUDGES, /charts\.spec\.ts/], use: phone },
  ],
});
