import assert from "node:assert/strict";
import { test } from "node:test";
import { shortcutName } from "./shortcuts.ts";

const press = (key: string, mods: Partial<Record<"shiftKey" | "ctrlKey" | "metaKey" | "altKey", boolean>> = {}) =>
  shortcutName({ key, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...mods });

test("plain keys map to names", () => {
  assert.equal(press(" "), "space");
  assert.equal(press("b"), "b");
  assert.equal(press("J"), "j");
  assert.equal(press("Enter"), "enter");
  assert.equal(press("Escape"), "escape");
});

test("? works with Shift, letters do not", () => {
  assert.equal(press("?", { shiftKey: true }), "?");
  assert.equal(press("B", { shiftKey: true }), null);
  assert.equal(press(" ", { shiftKey: true }), null);
});

test("Ctrl, Cmd and Alt always cancel", () => {
  assert.equal(press("f", { metaKey: true }), null);
  assert.equal(press("f", { ctrlKey: true }), null);
  assert.equal(press("?", { altKey: true }), null);
});
