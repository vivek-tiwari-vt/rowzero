import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

/** The screen checks in docs/03 §1.1 measure a filled week, including a completed model comparison. */
export default async function globalSetup() {
  // Servers that are already running keep their data.
  if (process.env.E2E_BASE_URL) return;
  const runDir = process.env.E2E_RUN_DIR;
  if (!runDir) throw new Error("Missing temporary Playwright database directory.");
  const api = `http://localhost:${Number(process.env.E2E_API_PORT ?? 8100)}/api/v1`;
  const database = path.join(runDir, "e2e.db");
  await promisify(execFile)("make", ["demo-seed", "SEED_ARGS=--rows 60 --skip-arena", `DEMO_API=${api}`], {
    cwd: new URL("../../../", import.meta.url),
    env: { ...process.env, DATABASE_URL: `sqlite+aiosqlite:///${database}` },
  });
}
