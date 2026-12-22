import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { auditFinish, auditWhole, FINISH_RULES } from "./support/finish";
import { measureLoad, SIZES } from "./support/load";
import { sidewaysNow } from "./support/measure";
import { PAGES } from "./support/pages";
import { loadsOf } from "./support/walked";

const sample = readFileSync(fileURLToPath(new URL("./support/finish-sample.html", import.meta.url)), "utf8");

test("the checker reports each planted fault, and nothing in the clean part", async ({ page }) => {
  await page.setContent(sample);
  const found = await page.evaluate(auditFinish);
  expect([...new Set(found.map((one) => one.rule))].sort()).toEqual([...FINISH_RULES].sort());
  expect(found.filter((one) => one.where.includes('in "clean'))).toEqual([]);
});

const scrollingPage = (inside: string) => `<!doctype html><body style="margin:0"><main style="height:100vh;overflow-y:auto;overflow-x:hidden">${inside}</main>`;

test("what is too wide inside a scrolling main is seen", async ({ page }) => {
  await page.setContent(scrollingPage('<div style="width:3000px;height:10px"></div>'));
  expect(await page.evaluate(sidewaysNow)).toHaveLength(1);
  expect((await page.evaluate(auditFinish)).map((one) => one.rule)).toEqual(["sideways"]);
});

test("words on top of each other below the first screen are seen", async ({ page }) => {
  const words = '<figure style="position:relative;height:90px;margin:1500px 0 0;font:15px/23px system-ui"><span style="position:absolute;left:0;top:0">Under these words</span><span style="position:absolute;left:30px;top:2px">there are others</span></figure>';
  // In <main> itself, and in a box of its own inside it, as beside a side panel.
  for (const inside of [words, `<div style="height:100%;overflow-y:auto">${words}</div>`]) {
    await page.setContent(scrollingPage(inside));
    expect((await auditWhole(page)).map((one) => one.rule)).toContain("overlap");
  }
});

test("a page that answers another status is written down, not thrown", async ({ browser, baseURL }) => {
  const load = await measureLoad(browser, baseURL!, { path: "/no-such-page" }, "light", SIZES[1]);
  expect(load.broken).toBe("answered 404, not 200");
});

for (const walked of PAGES) {
  test.describe(walked.path, () => {
    test("finish of docs/03 section 11", () => {
      const found = loadsOf(walked).flatMap((load) => load.finish.map((one) => `${load.theme} ${load.width}: ${one.rule} | ${one.where} | ${one.detail}`));
      expect(found).toEqual([]);
    });
    test("layout shift from load to idle under 0.02", () => {
      for (const load of loadsOf(walked)) expect(load.shift, `${load.theme} ${load.width}`).toBeLessThan(0.02);
    });
  });
}
