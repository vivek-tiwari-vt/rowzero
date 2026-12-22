import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiError, describeError, isUnreached } from "./errors.ts";

test("429 shows the wait, 503 shows the API's own message and is not a failure", () => {
  const limited = describeError(new ApiError(429, "Limit of 30 per 15 minutes.", 42));
  assert.equal(limited.tone, "warn");
  assert.match(limited.body, /Try again in 42 s\./);
  const down = describeError(new ApiError(503, "NEBIUS_API_KEY is not set."));
  assert.deepEqual([down.tone, down.body], ["warn", "NEBIUS_API_KEY is not set."]);
});

test("other statuses are critical and keep the detail", () => {
  assert.equal(describeError(new ApiError(0, "Cannot reach the API.")).title, "The service cannot be reached");
  assert.equal(describeError(new ApiError(500, "boom")).body, "boom");
  assert.equal(describeError(new ApiError(409, "Already approved.")).tone, "critical");
});

test("Next's plain 500 for a dead API reads as not reached; the API's own JSON answers do not", () => {
  assert.ok(isUnreached(500, null));
  assert.ok(!isUnreached(503, { detail: "No key is set." }));
  assert.ok(!isUnreached(404, null));
});
