import assert from "node:assert/strict";
import { test } from "node:test";
import config from "../../next.config.ts";

test("the rewrite does not cut a slow call", () => {
  // CHAT_TIMEOUT_S in apps/api is 120.
  assert.ok((config.experimental?.proxyTimeout ?? 30_000) > 120_000);
});
