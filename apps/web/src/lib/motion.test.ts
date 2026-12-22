import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { spring } from "motion";
import { cardDelay, DRAW, DRAW_END, DRAW_MARK, DRAW_POP, drawAt, drawWave, EASE_DRAW, EASE_OUT, FOLLOW, MOVE } from "./motion.ts";

const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
const ms = (style: { "--at": string }) => parseFloat(style["--at"]);

test("globals.css has the same durations and curves", () => {
  for (const [name, value] of Object.entries({ draw: DRAW, "draw-mark": DRAW_MARK, "draw-pop": DRAW_POP, "draw-end": DRAW_END, move: MOVE })) {
    assert.match(css, new RegExp(`--${name}: ${value}ms;`), name);
  }
  assert.ok(css.includes(`--ease-out: cubic-bezier(${EASE_OUT.join(", ")});`));
  assert.ok(css.includes(`--ease-draw: cubic-bezier(${EASE_DRAW.join(", ")});`));
});

test("everything has stopped 800 ms after a chart was seen", () => {
  assert.ok(cardDelay(1000) + DRAW + DRAW_END <= 800);
  assert.ok(MOVE <= 300);
  assert.deepEqual([0, 1, 4, 5].map(cardDelay), [0, 50, 200, 200]);
});

test("loop: delays never fall and end inside the draw", () => {
  for (let count = 1; count <= 500; count += 1) {
    let was = 0;
    for (let index = 0; index < count; index += 1) {
      const at = ms(drawAt(index, count));
      assert.ok(at >= was && at - was <= 40 + 1e-9);
      was = at;
    }
    assert.ok(was + DRAW_MARK <= DRAW + 1e-9);
  }
  for (const share of [-1, 0, 0.3, 1, 7]) assert.ok(ms(drawWave(share)) >= 0 && ms(drawWave(share)) + DRAW_POP <= DRAW);
});

test("CSS leaves `d` to MorphPath and draws only on screen with motion allowed", () => {
  const move = /\n {2}\.move \{[^}]*\}/.exec(css)![0];
  assert.doesNotMatch(move, /[\s:,]d var\(|[\s:,]d[,;]/);
  const start = css.indexOf("@media screen and (prefers-reduced-motion: no-preference) {");
  const end = css.indexOf("\n}", start);
  assert.ok(start > 0);
  for (const { index } of css.matchAll(/\[data-draw=/g)) assert.ok(index > start && index < end);
});

test("what follows the pointer arrives within 300 ms and never passes", () => {
  const follow = spring({ keyframes: [0, 300], ...FOLLOW });
  for (let t = 0; t <= 1500; t += 1) {
    const { value } = follow.next(t);
    assert.ok(value <= 300 + 1e-9, `${value} at ${t}`);
    if (t >= 300) assert.ok(value >= 294, `${value} at ${t}`);
  }
});

test("a dot comes in without moving: motion holds its place in the transform, which `scale` would shrink", () => {
  assert.doesNotMatch(/@keyframes dot-in \{[^}]*\}/.exec(css)![0], /scale|transform|translate/);
});
