import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { PAGES } from "./pages.ts";

test("every page has its own browser title", () => {
  const files = [...PAGES.map((page) => page.path), "/signin", "/signup", "/join/[token]"].map((path) => new URL(`../app${path}/page.tsx`, import.meta.url));
  for (const file of files) {
    assert.ok(existsSync(file), file.pathname);
    assert.match(readFileSync(file, "utf8"), /export const metadata: Metadata = \{ title:/, file.pathname);
  }
});
