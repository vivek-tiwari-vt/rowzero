import { rmSync } from "node:fs";
import { E2E_DB } from "./support/env";

export default function globalSetup() {
  if (process.env.E2E_BASE_URL) return;
  for (const suffix of ["", "-journal", "-wal", "-shm"]) rmSync(`${E2E_DB}${suffix}`, { force: true });
}
