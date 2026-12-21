import assert from "node:assert/strict";
import { test } from "node:test";
import { SHORTCUTS, shortcutName } from "./shortcuts.ts";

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

test("N opens notifications and every listed shortcut resolves from a real key press", () => {
  assert.equal(press("n"), "n");
  assert.equal(press("N", { shiftKey: true }), null);
  assert.deepEqual(SHORTCUTS.find((shortcut) => shortcut.action === "Open notifications")?.keys, ["N"]);
  const names = SHORTCUTS.flatMap((shortcut) => shortcut.names);
  assert.equal(new Set(names).size, names.length);
  const keyFor: Record<string, string> = { space: " ", enter: "Enter", escape: "Escape" };
  for (const name of names) assert.equal(press(keyFor[name] ?? name, name === "?" ? { shiftKey: true } : {}), name);
});
