import assert from "node:assert/strict";
import { test } from "node:test";
import config from "../../next.config.ts";

test("the rewrite does not cut a slow call", () => {
  // CHAT_TIMEOUT_S in apps/api is 120.
  assert.ok((config.experimental?.proxyTimeout ?? 30_000) > 120_000);
});

test("the three old screens go to their new homes", async () => {
  const redirects = (await config.redirects?.()) ?? [];
  for (const [source, destination] of [["/arena", "/app/proof"], ["/connect", "/app/add"], ["/finops", "/app/proof#recovery"]]) {
    assert.equal(redirects.find((one) => one.source === source)?.destination, destination);
  }
});
