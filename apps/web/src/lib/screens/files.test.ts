import assert from "node:assert/strict";
import { test } from "node:test";
import { FILES, stored } from "../../../scripts/make-screen-files.mjs";

test("the API's screen files are those of the library and the prepared screens", () => {
  for (const [name, text] of Object.entries(FILES)) assert.equal(stored(name), text, `${name}: run node scripts/make-screen-files.mjs`);
});
