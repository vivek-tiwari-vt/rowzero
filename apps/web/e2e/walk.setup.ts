import { writeFileSync } from "node:fs";
import { test } from "@playwright/test";
import { measureLoad, SIZES } from "./support/load";
import { PAGES } from "./support/pages";
import { THEMES, walkedFile, type Load } from "./support/walked";

// The judges depend on this project, so a page's fault is written down, never thrown.
for (const walked of PAGES) {
  test(`walk ${walked.path}`, async ({ browser, baseURL }) => {
    test.setTimeout(8 * 60_000);
    const loads: Load[] = [];
    for (const size of SIZES)
      for (const theme of THEMES) {
        loads.push(await measureLoad(browser, baseURL!, walked, theme, size));
        writeFileSync(walkedFile(walked), JSON.stringify(loads, null, 1));
      }
  });
}
