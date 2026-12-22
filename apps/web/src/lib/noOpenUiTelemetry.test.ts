import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import * as stub from "./noOpenUiTelemetry.ts";

test("the stub has every name the language package takes from its telemetry chunk", () => {
  const dist = new URL("../../node_modules/@openuidev/lang-core/dist/", import.meta.url);
  const wanted = readdirSync(dist)
    .filter((file) => file.endsWith(".mjs") && file !== "postinstall.mjs")
    .flatMap((file) => [...readFileSync(new URL(file, dist), "utf8").matchAll(/import \{([^}]*)\} from "\.\/shared-[\w-]+\.mjs"/g)])
    .flatMap((found) => found[1].split(",").map((part) => part.trim().split(" ")[0]));
  assert.ok(wanted.length > 0);
  for (const name of wanted) assert.ok(name in stub, name);
});
