import { defineConfig, devices, type PlaywrightTestConfig } from "@playwright/test";
import { E2E_DB } from "./e2e/support/env";
import { GUIDE_KEY, GUIDE_SEEN } from "./src/lib/guide";

const external = process.env.E2E_BASE_URL;
const baseURL = external ?? "http://localhost:3000";
const MINUTE = 60_000;

const python = { stdout: "pipe", stderr: "pipe", reuseExistingServer: false, timeout: 5 * MINUTE } as const;

type WebServer = Exclude<PlaywrightTestConfig["webServer"], undefined | unknown[]>;

const servers: WebServer[] = [
  {
    ...python,
    name: "gpu worker",
    command: "uv run --python 3.12 --with-requirements requirements.txt uvicorn server:app --port 8090",
    cwd: "../../services/gpu_worker",
    url: "http://localhost:8090/health",
    env: { S3_ENDPOINT_URL: "", GPU_EXECUTION_BACKEND: "auto" },
  },
  {
    ...python,
    name: "api",
    command: "uv run --python 3.12 --extra dev uvicorn app.main:app --port 8000",
    cwd: "../api",
    url: "http://localhost:8000/api/v1/health",
    env: {
      DATABASE_URL: `sqlite+aiosqlite:///${E2E_DB}`,
      GPU_WORKER_URL: "http://localhost:8090",
      GPU_WORKER_FALLBACK_URL: "",
      NEBIUS_API_KEY: "",
      NEBIUS_FAST_MODEL_ID: "",
      NEBIUS_REASONING_MODEL_ID: "",
      CORS_ORIGINS: "http://localhost:3000",
    },
  },
  {
    name: "web",
    command: "npm run build && npm run start",
    url: "http://localhost:3000",
    stdout: "pipe",
    stderr: "pipe",
    reuseExistingServer: false,
    timeout: 10 * MINUTE,
    env: { NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1", NEXT_PUBLIC_API_BASE_URL: "http://localhost:8000/api/v1" },
  },
];

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 2 * MINUTE,
  expect: { timeout: 15_000 },
  reporter: "list",
  use: {
    baseURL,
    // Every test starts with the guided tour already ended; guide.spec.ts starts empty.
    storageState: { cookies: [], origins: [{ origin: new URL(baseURL).origin, localStorage: [{ name: GUIDE_KEY, value: GUIDE_SEEN }] }] },
    reducedMotion: "reduce",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
      webServer: external ? undefined : servers,
    },
  ],
});
