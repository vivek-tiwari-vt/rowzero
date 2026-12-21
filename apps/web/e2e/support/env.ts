import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

export const REPO_ROOT = path.resolve(here, "../../../..");
export const E2E_DB = path.join(tmpdir(), "rowzero-e2e.db");
export const API_URL = process.env.E2E_API_URL ?? "http://localhost:8000/api/v1";
export const WORKSPACE = "fintech_checkout";
