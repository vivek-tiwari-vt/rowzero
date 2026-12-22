import { expect, test } from "@playwright/test";
import { PAGES } from "./support/pages";
import { loadsOf } from "./support/walked";

for (const walked of PAGES) {
  test(`${walked.path}: no serious accessibility finding in either theme`, () => {
    const found = loadsOf(walked).flatMap((load) => (load.axe ?? []).map((line) => `${load.theme}: ${line}`));
    expect(found).toEqual([]);
  });
}
