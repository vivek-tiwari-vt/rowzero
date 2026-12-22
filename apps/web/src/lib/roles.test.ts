import assert from "node:assert/strict";
import { test } from "node:test";
import { refusal } from "./roles.ts";

const user = { id: "1", name: "V", email: "v@example.com", role: "viewer" as const, muted_kinds: [] };

test("allowed is silent; refused names the role needed and your own", () => {
  assert.equal(refusal({ can: ["approve"], user }, "approve"), null);
  assert.equal(refusal({ can: [], user }, "approve"), "This needs the Approver role. Your role is Viewer.");
  assert.equal(refusal({ can: [], user: null }, "manage_team"), "This needs the Admin role. Sign in to a team first.");
});
