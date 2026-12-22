import assert from "node:assert/strict";
import { test } from "node:test";
import { fieldProblem, formProblems, type FieldKind } from "./formCheck.ts";

test("empty, not an address and too short are each said; anything else passes", () => {
  for (const kind of ["name", "team", "email", "password", "newPassword"] as FieldKind[]) assert.ok(fieldProblem(kind, "  "), kind);
  assert.ok(fieldProblem("email", "name"));
  assert.equal(fieldProblem("email", " a@example.com "), null);
  assert.ok(fieldProblem("newPassword", "123456789"));
  assert.equal(fieldProblem("newPassword", "1234567890"), null);
  assert.equal(fieldProblem("password", "1"), null);
});

test("the wrong fields come in the form's order", () => {
  const values: Record<string, string> = { name: "A", email: "", password: "" };
  assert.deepEqual(Object.keys(formProblems({ name: "name", email: "email", password: "password" }, (name) => values[name] ?? "")), ["email", "password"]);
});
