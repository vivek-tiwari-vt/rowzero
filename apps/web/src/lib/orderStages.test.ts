import assert from "node:assert/strict";
import { test } from "node:test";
import { wordsFor } from "./labels/index.ts";
import { orderStages, stagesFinding } from "./orderStages.ts";

const words = wordsFor("fintech_checkout");
const random = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

test("every order is counted once in and once out, in at most eight boxes", () => {
  const next = random(7);
  const statuses = ["no_viable_action", "shadow_logged", "awaiting_approval", "auto_executed", "approved", "declined"];
  for (let trial = 0; trial < 200; trial++) {
    const links: { source: string; target: string; orders: number }[] = [];
    const fine = Math.floor(next() * 5);
    if (fine) links.push({ source: "arrived", target: "fine", orders: fine }, { source: "fine", target: "no_action", orders: fine });
    let wrong = 0;
    for (let problem = 0; problem < 6; problem++) {
      let total = 0;
      for (const status of statuses) {
        const orders = Math.floor(next() * 3);
        total += orders;
        if (orders) links.push({ source: `problem:p${problem}`, target: status, orders });
      }
      if (total) links.push({ source: "arrived", target: `problem:p${problem}`, orders: total });
      wrong += total;
    }
    const stages = orderStages(links, words);
    assert.ok(stages.nodes.length <= 8);
    assert.equal(stages.arrived, fine + wrong);
    assert.equal(stages.edges.filter((edge) => edge.source === "wrong").reduce((sum, edge) => sum + edge.value, 0), wrong);
  }
  assert.equal(stagesFinding(orderStages([], words), words.noun), null);
});
