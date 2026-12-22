import assert from "node:assert/strict";
import { test } from "node:test";
import type { FlowEdge, FlowNode, GraphNode, StepBar } from "../charts.ts";
import { inBox, shownBubbles, toggled } from "./bubbles.ts";
import { formatAs } from "../format.ts";
import { changeWord, sharedFigures, slopeWords } from "./figures.ts";
import { flowColumns, flowLayout, through } from "./flow.ts";
import { BOX_MIN_WIDTH, graphHeight, graphLayout, graphPath, listGroups, ROOMY, TIGHT, wrapNodes } from "./graph.ts";
import { clipBands, fitsBand, lanes, minuteTicks, stackDots, timeLabels, utcTime } from "./lanes.ts";
import { isSideways, limitForKey, limitSaid, snapLimit, splitAtLimit } from "./limit.ts";
import { block } from "./path.ts";
import { namePlace, spread } from "./spread.ts";
import { timeline } from "./timeline.ts";
import { boxWords, squarify } from "./treemap.ts";
import { barState, uptimeSlots } from "./uptime.ts";
import { waterfall, waterfallFigures } from "./waterfall.ts";

let seed = 11;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const many = <T>(count: number, make: (index: number) => T) => Array.from({ length: count }, (_, index) => make(index));
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b));

test("loop: spread labels are apart, in order and inside; evenly shared when they cannot fit", () => {
  for (let run = 0; run < 500; run += 1) {
    const wanted = many(1 + Math.floor(random() * 30), () => random() * 300);
    const at = spread(wanted, 16, 8, 208);
    const room = wanted.length > 1 ? Math.min(16, 200 / (wanted.length - 1)) : 16;
    const sorted = [...at].sort((a, b) => a - b);
    assert.ok(at.every((y) => y >= 8 - 1e-6 && y <= 208 + 1e-6));
    sorted.forEach((y, i) => i && assert.ok(y - sorted[i - 1] >= room - 1e-6, `${wanted}`));
    wanted.forEach((a, i) => wanted.forEach((b, j) => a < b && assert.ok(at[i] <= at[j] + 1e-6)));
  }
  assert.deepEqual(spread([50], 16, 0, 100), [50]);
});

test("waterfall adds up, takes whatever the sign, and totals stand on zero", () => {
  const { bars, domain } = waterfall([
    { id: "a", label: "a", value: 100, kind: "add" },
    { id: "b", label: "b", value: 30, kind: "take" },
    { id: "c", label: "c", value: -90, kind: "take" },
    { id: "t", label: "t", value: 999, kind: "total" },
  ]);
  assert.deepEqual(bars.map((bar) => [bar.from, bar.to, bar.change]), [[0, 100, 100], [100, 70, -30], [70, -20, -90], [0, -20, -20]]);
  assert.deepEqual(domain, [-20, 100]);
  assert.deepEqual(waterfall([]).domain, [0, 0]);
});

test("loop: flow keeps heights, never overlaps and has no NaN", () => {
  for (let run = 0; run < 300; run += 1) {
    const nodes: FlowNode[] = many(3 + Math.floor(random() * 10), (i) => ({ id: `n${i}`, label: "n", stage: i % 3, color: "series-1" }));
    const edges: FlowEdge[] = many(Math.floor(random() * 20), () => ({
      source: `n${Math.floor(random() * nodes.length)}`,
      target: `n${Math.floor(random() * nodes.length)}`,
      value: run % 7 === 0 ? 0 : Math.floor(random() * 50),
    }));
    const { nodes: placed, ribbons } = flowLayout(nodes, edges, 400, 16);
    assert.equal(placed.length, nodes.length);
    for (const item of placed) {
      assert.ok(Number.isFinite(item.y) && Number.isFinite(item.height) && item.y >= -1e-6 && item.y + item.height <= 400 + 1e-6);
      const thick = (end: "source" | "target") => ribbons.reduce((sum, r) => (r.edge[end] === item.node.id ? sum + r.thick : sum), 0);
      assert.ok(near(item.height, Math.max(thick("source"), thick("target"))));
      for (const other of placed) {
        if (other === item || other.column !== item.column || other.y < item.y) continue;
        assert.ok(other.y >= item.y + item.height - 1e-6, "nodes of a column do not overlap");
      }
    }
    assert.ok(ribbons.every((r) => [r.from, r.to, r.thick].every(Number.isFinite)));
  }
});

test("flow uncrosses a swapped pair and lights all that passes through", () => {
  const node = (id: string, stage: number): FlowNode => ({ id, label: id, stage, color: "series-1" });
  const edges = [
    { source: "a", target: "d", value: 5 },
    { source: "b", target: "c", value: 5 },
    { source: "d", target: "e", value: 5 },
  ];
  const { nodes } = flowLayout([node("a", 0), node("b", 0), node("c", 1), node("d", 1), node("e", 2)], edges, 200, 16);
  const y = (id: string) => nodes.find((item) => item.node.id === id)!.y;
  assert.equal(y("a") < y("b"), y("d") < y("c"));
  const lit = through("d", edges);
  assert.deepEqual([...lit.nodes].sort(), ["a", "d", "e"]);
  assert.equal(lit.edges.size, 2);
});

test("loop: treemap areas are proportional, fill the box and do not overlap", () => {
  for (let run = 0; run < 300; run += 1) {
    const items = many(1 + Math.floor(random() * 20), (i) => ({ id: `${i}`, value: random() < 0.1 ? 0 : 1 + random() * 10 ** (random() * 3) }));
    const box = { x: 5, y: 7, width: 1 + random() * 900, height: 1 + random() * 400 };
    const rects = squarify(items, box);
    const total = items.reduce((sum, item) => sum + item.value, 0);
    assert.equal(rects.length, items.filter((item) => item.value > 0).length);
    rects.forEach((a, i) => {
      assert.ok(near(a.width * a.height, (a.item.value / total) * box.width * box.height));
      assert.ok(a.x >= box.x - 1e-6 && a.y >= box.y - 1e-6 && a.x + a.width <= box.x + box.width + 1e-6 && a.y + a.height <= box.y + box.height + 1e-6);
      for (const b of rects.slice(i + 1)) {
        const over = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
        assert.ok(over < 1e-6);
      }
    });
  }
  assert.deepEqual(squarify([{ id: "a", value: 0 }], { x: 0, y: 0, width: 10, height: 10 }), []);
});

test("the limit: at the limit starts alone, sides add up, keys and drags stay whole and inside", () => {
  const dots = many(40, (i) => ({ id: `${i}`, cost: i, worth: 2, label: "" }));
  assert.deepEqual(splitAtLimit(dots, 10), { alone: { count: 11, worth: 22 }, asks: { count: 29, worth: 58 } });
  assert.equal(snapLimit(12.6, 100), 13);
  assert.equal(snapLimit(-4, 100), 0);
  assert.equal(snapLimit(Number.NaN, 100), 0);
  assert.equal(limitForKey({ key: "ArrowLeft" }, 0, 100), 0);
  assert.equal(limitForKey({ key: "PageUp" }, 95, 100), 100);
  assert.equal(limitForKey({ key: "Home" }, 50, 100), 0);
  assert.equal(limitForKey({ key: "End" }, 50, 100), 100);
  assert.equal(limitForKey({ key: "a" }, 50, 100), null);
});

test("loop: events that would touch take different lanes, up to the most", () => {
  for (let run = 0; run < 300; run += 1) {
    const at = many(Math.floor(random() * 40), () => random() * 600);
    const lane = lanes(at, 10);
    at.forEach((a, i) => at.forEach((b, j) => i < j && lane[i] === lane[j] && assert.ok(Math.abs(a - b) >= 10)));
    const { dots, more } = stackDots(at, 10, 3, 24);
    assert.deepEqual([...dots.map((dot) => dot.index), ...more.flat()].sort((a, b) => a - b), at.map((_, i) => i), "every event is a dot or counted, once");
    assert.ok(dots.every((dot) => dot.lane < 3) && more.every((group) => group.length > 1));
    dots.forEach((a, i) => dots.slice(i + 1).forEach((b) => a.lane === b.lane && assert.ok(Math.abs(at[a.index] - at[b.index]) >= 10, "no dot on a dot")));
  }
  const from = Date.UTC(2026, 11, 21, 10, 3);
  const ticks = minuteTicks(from, from + 3_600_000, 6);
  assert.ok(ticks.length > 1 && ticks.length <= 6);
  assert.equal(utcTime(ticks[0]), "10:15");
});

test("timeline stays inside the run and names the slowest step without children", () => {
  const step = (id: string, startMs: number, durationMs: number, depth: number): StepBar => ({ id, label: id, startMs, durationMs, depth, color: "series-1" });
  const { bars, slowest } = timeline([step("whole", 0, 100, 0), step("a", 0, 30, 1), step("b", 90, 50, 1)], 100);
  assert.equal(slowest?.id, "b");
  assert.equal(bars[2].left + bars[2].width, 100);
  assert.equal(timeline([step("a", 5, 5, 0)], 0).bars[0].width, 0);
  assert.equal(timeline([], 100).slowest, null);
});

test("uptime and bubbles", () => {
  assert.equal(barState(null).tone, null);
  assert.equal(barState(0).tone, "status-critical");
  assert.equal(barState(0.5).tone, "status-warn");
  assert.equal(barState(1).tone, "status-safe");

  const points = many(400, (i) => ({ id: `${i}`, x: i, y: i, size: i, color: "series-1" as const, label: "" }));
  assert.equal(shownBubbles(points).length, 300);
  assert.equal(shownBubbles(points)[0].id, "399");
  assert.deepEqual(inBox(points, { x: 3, y: 3 }, { x: 1, y: 1 }), ["1", "2", "3"]);

});

const parts = (figure: string) => Number(figure.replace(/[=+$, ]/g, "").replace("−", "-"));

test("loop: printed waterfall steps add up to the printed total", () => {
  for (let run = 0; run < 1000; run += 1) {
    const scale = run % 3 === 0 ? 5 : 400;
    const steps = [...many(4, (i) => ({ id: `${i}`, label: "", value: random() * scale, kind: random() < 0.6 ? ("add" as const) : ("take" as const) })), { id: "t", label: "", value: 0, kind: "total" as const }];
    const figures = waterfallFigures(waterfall(steps).bars, "usd").map(parts);
    assert.ok(near(figures.slice(0, 4).reduce((a, b) => a + b, 0), figures[4]), `${figures}`);
  }
  const same = waterfall([
    { id: "a", label: "", value: 100.4, kind: "add" },
    { id: "b", label: "", value: 100.4, kind: "add" },
    { id: "c", label: "", value: 0, kind: "take" },
    { id: "t", label: "", value: 0, kind: "total" },
  ]);
  assert.deepEqual(waterfallFigures(same.bars, "usd"), ["+$100", "+$101", "$0", "= $201"]);
});

test("before and after in words: one side missing, money falls, changes that round away", () => {
  assert.equal(slopeWords({ before: null, after: 40 }, "score").end, "40, new");
  assert.equal(slopeWords({ before: 40, after: null }, "score").end, "not measured");
  assert.equal(slopeWords({ before: 50, after: 20 }, "usd_change").end, "+$20, down $30");
  assert.equal(slopeWords({ before: 70.4, after: 70.6 }, "score").change, "up 1");
  assert.equal(slopeWords({ before: 70.6, after: 71.4 }, "score").change, "no change");
  assert.equal(sharedFigures("percent", [0.05, 0.5]).text(0.5), "50.0%");
});

test("loop: a crowded group of labels is centred on what it wanted", () => {
  assert.deepEqual(spread([100, 100, 100, 100], 18, 0, 300), [73, 91, 109, 127]);
  for (let run = 0; run < 300; run += 1) {
    const wanted = many(2 + Math.floor(random() * 6), () => 500 + random() * 20);
    const off = spread(wanted, 18, 0, 1000).reduce((sum, at, i) => sum + at - wanted[i], 0);
    assert.ok(Math.abs(off) < 1e-6 * wanted.length);
  }
});

test("a drag is only a clearly sideways one, the browser keeps its shortcuts, counts read as words", () => {
  assert.equal(isSideways(2, 120), false);
  assert.equal(isSideways(5, 0), false);
  assert.equal(isSideways(-20, 6), true);
  assert.equal(limitForKey({ key: "ArrowLeft", metaKey: true }, 50, 100), null);
  assert.equal(limitForKey({ key: "ArrowLeft", altKey: true }, 50, 100), null);
  assert.equal(limitSaid({ count: 1, worth: "$5" }, { count: 0, worth: "$0" }), "1 fix starts by itself, worth $5. 0 ask you, worth $0.");
});

test("four stages keep readable names at phone and card widths, no two sharing a gap", () => {
  for (const width of [326, 500]) {
    const { step, room, lastRoom } = flowColumns(width, 4, 12, 56);
    assert.ok(room >= 50 && lastRoom >= 56, `${width}: ${room} ${lastRoom}`);
    assert.ok(12 + 4 + room <= step, "words stop before the next column");
    assert.ok(3 * step + 12 + 4 + lastRoom <= width + 1e-6);
  }
});

test("bands outside the window are dropped, those across an edge are cut", () => {
  const band = (from: number, to: number) => ({ from, to, label: "Stopped" });
  assert.deepEqual(clipBands([band(-20, -10), band(-5, 5), band(90, 120), band(110, 130)], 0, 100), [band(0, 5), band(90, 100)]);
});

test("every part shares one time axis, newest last", () => {
  const bar = (at: string) => ({ at });
  const { times, slots } = uptimeSlots([{ bars: [bar("2026-12-21T10:00Z"), bar("2026-12-21T10:01Z"), bar("2026-12-21T10:02Z")] }, { bars: [bar("2026-12-21T10:01Z")] }], 2);
  assert.deepEqual(times, ["2026-12-21T10:01Z", "2026-12-21T10:02Z"]);
  const late = uptimeSlots([{ bars: [bar("2026-12-21T10:00:00Z")] }, { bars: [bar("2026-12-21T10:00:01Z")] }], 60);
  assert.equal(late.times.length, 1, "checks of the same minute share a slot");
  assert.deepEqual(slots.map((row) => row.map(Boolean)), [[true, true], [true, false]]);
});

test("choosing by key adds, takes away and ends at nothing", () => {
  assert.deepEqual(toggled(undefined, "a"), ["a"]);
  assert.deepEqual(toggled(new Set(["a"]), "b"), ["a", "b"]);
  assert.equal(toggled(new Set(["a"]), "a"), null);
});

const node = (id: string, column: number, row: number): GraphNode => ({ id, label: id, column, row, state: "waiting" });

/** Points along a path of M, L and C commands. */
function walk(d: string) {
  const out: [number, number][] = [];
  let at: [number, number] = [0, 0];
  for (const [, command, rest] of d.matchAll(/([MLC])([^MLC]+)/g)) {
    const n = rest.trim().split(" ").map(Number);
    const p: [number, number][] = [at, ...many(n.length / 2, (i): [number, number] => [n[2 * i], n[2 * i + 1]])];
    for (let t = 0; command !== "M" && t <= 1; t += 0.02) {
      const mix = (axis: 0 | 1) => (command === "L" ? p[0][axis] + (p[1][axis] - p[0][axis]) * t : (1 - t) ** 3 * p[0][axis] + 3 * (1 - t) ** 2 * t * p[1][axis] + 3 * (1 - t) * t * t * p[2][axis] + t ** 3 * p[3][axis]);
      out.push([mix(0), mix(1)]);
    }
    at = p[p.length - 1];
  }
  return out;
}

test("loop: no line passes behind a box, and the grid makes room for it", () => {
  for (const size of [ROOMY, TIGHT]) {
    for (let run = 0; run < 200; run += 1) {
      const nodes = many(12, (i) => node(`${i}`, i % 4, Math.floor(i / 4))).filter(() => random() < 0.8);
      const edges = nodes.flatMap((a) => nodes.filter((b) => b.column > a.column).map((b) => ({ source: a.id, target: b.id })));
      const layout = graphLayout(nodes, 900, size);
      if (!layout) continue;
      const box = (id: string) => layout.boxes.find((item) => item.node.id === id)!;
      for (const edge of edges) {
        const [from, to] = [box(edge.source), box(edge.target)];
        if (to.node.column - from.node.column < 2) continue;
        for (const [x, y] of walk(graphPath(from, to, layout.boxes, size))) {
          assert.ok(y <= graphHeight(nodes, edges, size));
          for (const other of layout.boxes) {
            const straightThrough = x > other.x && x < other.x + other.width && y > other.y && y < other.y + size.box;
            if (other !== from && other !== to && other.node.column > from.node.column && other.node.column < to.node.column) assert.ok(!straightThrough, `${edge.source} to ${edge.target} behind ${other.node.id}`);
          }
        }
      }
    }
  }
});

test("the narrow grid lists, joins only what is linked and keeps a column's steps together", () => {
  const nodes = [node("c", 2, 0), node("b", 1, 1), node("d", 1, 0), node("a", 0, 0)];
  assert.equal(graphLayout(nodes, 3 * BOX_MIN_WIDTH), null);
  assert.ok(graphLayout(nodes, 900)!.boxes.every((box) => box.x >= 0 && box.x + box.width <= 900 + 1e-6));
  const groups = listGroups(nodes, [{ source: "a", target: "b", isBusy: true }, { source: "a", target: "c" }]);
  assert.deepEqual(groups.map((group) => [group.nodes.map((n) => n.id), group.joined, group.busy]), [[["a"], false, false], [["d", "b"], true, true], [["c"], false, false]]);
});

test("loop: no treemap box is thinner than asked where equal boxes would not be", () => {
  for (let run = 0; run < 300; run += 1) {
    const items = many(1 + Math.floor(random() * 12), (i) => ({ id: `${i}`, value: 1 + random() * 10 ** (random() * 5) }));
    const box = { x: 0, y: 0, width: 120 + random() * 800, height: 60 + random() * 300 };
    const rects = squarify(items, box, 8);
    assert.ok(rects.every((rect) => Math.min(rect.width, rect.height) >= 8 - 1e-6 && items.includes(rect.item)), JSON.stringify({ items, box }));
    assert.ok(near(rects.reduce((sum, rect) => sum + rect.width * rect.height, 0), box.width * box.height));
  }
});

test("loop: a box's words fit 8 px inside it, the name first", () => {
  assert.deepEqual(boxWords(138, 36, "Fake accounts", "A very long name for a fix nobody could shorten", "$520"), { title: false, fix: false, figure: false });
  assert.deepEqual(boxWords(138, 52, "Fake accounts", "Ring", "$520"), { title: true, fix: false, figure: true });
  const long = "A very long name for a fix nobody could shorten";
  assert.deepEqual(boxWords(96, 52, long, long, "$1"), { title: false, fix: true, figure: true });
  assert.deepEqual(boxWords(95, 52, long, long, "$1"), { title: false, fix: false, figure: false });
  for (let run = 0; run < 500; run += 1) {
    const [width, height] = [random() * 300, random() * 120];
    const texts = { title: "g".repeat(1 + Math.floor(random() * 30)), fix: "f".repeat(1 + Math.floor(random() * 30)), figure: "$".repeat(1 + Math.floor(random() * 8)) };
    const shown = boxWords(width, height, random() < 0.5 ? texts.title : null, texts.fix, texts.figure);
    const lines = (["title", "fix", "figure"] as const).filter((key) => shown[key]);
    assert.equal(shown.figure, shown.title || shown.fix, "a name and its figure, or neither");
    const first = shown.title ? "title" : "fix";
    assert.ok(lines.every((key) => texts[key].length * 7 + 16 <= width || (key === first && width >= 96)));
    assert.ok(!lines.length || lines.length * 16 + 16 <= height);
  }
});

test("loop: a group's name stays inside the plot and off the dots of a small group", () => {
  for (let run = 0; run < 500; run += 1) {
    const [width, height] = [200 + random() * 400, 160 + random() * 200];
    const dots = many(1 + Math.floor(random() * 3), () => ({ x: 12 + random() * (width - 24), y: 12 + random() * (height - 24) }));
    const word = 20 + random() * (width - 20);
    const at = namePlace(dots, word, width, height);
    assert.ok(at.x - word / 2 >= -1e-6 && at.x + word / 2 <= width + 1e-6 && at.y >= 0 && at.y <= height);
    // Beside, above or below, no dot is under the word (a dot is 8 px, the word 19 px high).
    assert.ok(dots.every((dot) => Math.abs(dot.x - at.x) >= word / 2 + 4 - 1e-6 || Math.abs(dot.y - at.y) >= 13.5 - 1e-6), JSON.stringify({ dots, word, width, height, at }));
  }
});

test("a change says which way in words, without a sign", () => {
  assert.equal(changeWord(2020, "$2,020"), "Up $2,020");
  assert.equal(changeWord(-310, "$310"), "Down $310");
  assert.equal(changeWord(0, "$0"), "No change");
  for (const format of ["usd", "usd_change", "count", "score", "percent", "ms", "decimal", "hours"] as const) {
    const said = (value: number) => changeWord(value, formatAs(format, Math.abs(value)));
    for (const dust of [5.55e-17, -1.11e-16]) assert.equal(said(dust), "No change", format);
    assert.match(said(3), /^Up /, format);
    assert.match(said(-3), /^Down /, format);
  }
  assert.equal(changeWord(0.004, "$0.00"), "No change");
  assert.equal(changeWord(0.0003, "0.0%"), "No change");
  assert.equal(changeWord(0.01, "$0.01"), "Up $0.01");
});

test("a band shows its word only where it fits whole", () => {
  assert.equal(fitsBand("Stopped", 57), true);
  assert.equal(fitsBand("Stopped", 56), false);
});

const pairs = (text: string) => text.split(" ").map((pair) => pair.split(",").map(Number));
test("a block's three faces share its near corner and fill its outline", () => {
  const { left, right, top } = block(-36, -36, 0, 72, 72, 18);
  for (const face of [left, right, top]) assert.ok(pairs(face).some(([x, y]) => x === 0 && y === 36));
  const all = [left, right, top].flatMap(pairs);
  assert.deepEqual([Math.min(...all.map((p) => p[0])), Math.max(...all.map((p) => p[0])), Math.min(...all.map((p) => p[1])), Math.max(...all.map((p) => p[1]))], [-62.4, 62.4, -36, 54]);
});

test("a strip has at least three times under it on a phone, apart, with UTC after the last only", () => {
  // Every whole-minute length from five minutes to a day, at 390 and 375 px phones and wider.
  for (const width of [309, 324, 500, 1100])
    for (const start of [0, 55_000, 7 * 60_000, 13 * 3_600_000 + 55_000])
      for (let minutes = 5; minutes <= 1440; minutes += 1) {
        const from = Date.UTC(2026, 11, 22) + start;
        const to = from + minutes * 60_000;
        const labels = timeLabels(from, to, (at) => 16 + ((at - from) / (to - from)) * (width - 32), width);
        const where = `${minutes} minutes from ${new Date(from).toISOString()} at ${width}`;
        assert.ok(labels.length >= 3, `${where}: ${labels.length}`);
        assert.ok(labels.every((label, i) => label.text.endsWith(" UTC") === (i === labels.length - 1)), where);
        assert.ok(labels.every((label, i) => !i || label.left - labels[i - 1]!.left >= ((label.text.length + labels[i - 1]!.text.length) * 7) / 2), where);
      }
});

test("a wrapped path keeps its columns aligned and its line between the rows", () => {
  const path = Array.from({ length: 9 }, (_, column): GraphNode => ({ id: `${column}`, label: "s", column, row: 0, state: "done" }));
  const wrapped = wrapNodes(path, 5);
  assert.deepEqual(wrapped.map((n) => [n.column, n.row]).slice(4, 7), [[4, 0], [0, 1], [1, 1]]);
  const { boxes } = graphLayout(wrapped, 1084)!;
  assert.equal(boxes[5].x, boxes[0].x);
  const [from, to] = [boxes[4].x + boxes[4].width / 2, boxes[5].width / 2];
  assert.equal(graphPath(boxes[4], boxes[5], boxes), `M${from} 80L${from} 88L${to} 88L${to} 96`);
  assert.equal(graphHeight(wrapped, [{ source: "4", target: "5" }]), 176);
});
