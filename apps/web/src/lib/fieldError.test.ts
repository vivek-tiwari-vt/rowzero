import assert from "node:assert/strict";
import { test } from "node:test";
import { fieldError, formError } from "./fieldError.ts";

test("a refused field gets a plain sentence, never the validator's", () => {
  const detail = "email: String should match pattern '^[^@\\s]{1,64}@[^@\\s.]+(\\.[^@\\s.]+)+$'";
  assert.equal(fieldError(detail, "email"), "Write the whole address, like name@shop.com.");
  assert.equal(fieldError(detail, "name"), null);
  assert.equal(fieldError("That email address is taken.", "email"), null);
  assert.equal(fieldError(undefined, "email"), null);
});

test("the form repeats only what no field took", () => {
  const fields = ["name", "email"];
  assert.equal(formError({ detail: "email: x" }, fields), null);
  const taken = { detail: "That email address is taken." };
  assert.equal(formError(taken, fields), taken);
  assert.equal(formError(null, fields), null);
});
