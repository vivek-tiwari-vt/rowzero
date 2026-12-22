import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { apiGroups } from "./siteApi.ts";

const { paths } = JSON.parse(readFileSync(new URL("./api/openapi.json", import.meta.url), "utf8")) as { paths: Record<string, object> };

test("every call of the API has a subject, once", () => {
  const groups = apiGroups(paths);
  const calls = groups.flatMap((group) => group.calls);
  assert.equal(calls.length, Object.values(paths).reduce((sum, methods) => sum + Object.keys(methods).length, 0));
  assert.equal(new Set(calls).size, calls.length);
  assert.ok(!groups.some((group) => group.title === "Other"), groups.find((group) => group.title === "Other")?.calls.join());
});

test("the filter narrows by any words of a call", () => {
  assert.deepEqual(apiGroups(paths, "nothing like this"), []);
  assert.ok(apiGroups(paths, "APPROVE").flatMap((group) => group.calls).every((call) => call.includes("approve")));
});
