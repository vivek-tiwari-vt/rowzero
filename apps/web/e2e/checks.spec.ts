import { expect, test } from "@playwright/test";
import { PAGES } from "./support/pages";
import { loadsOf } from "./support/walked";

/** What every page owes a visitor, judged on what the walk collected. */
for (const walked of PAGES) {
  test.describe(walked.path, () => {
    test("answers, settles and can be measured", () => {
      expect(loadsOf(walked).flatMap((load) => (load.broken ? [`${load.theme} ${load.width}: ${load.broken}`] : []))).toEqual([]);
    });
    test("one h1", () => {
      for (const load of loadsOf(walked)) if (load.h1 !== undefined) expect(load.h1, load.theme).toBe(1);
    });
    test("no console error, no failed request, nothing from another host", () => {
      const found = loadsOf(walked).flatMap((load) => [...load.errors, ...load.failed, ...load.foreign].map((line) => `${load.theme} ${load.width}: ${line}`));
      expect(found).toEqual([]);
    });
    test("nothing scrolls sideways at 375, 768 and 1280", () => {
      expect(loadsOf(walked).flatMap((load) => load.sideways ?? [])).toEqual([]);
    });
    test("focus can be seen", () => {
      expect(loadsOf(walked).flatMap((load) => load.unfocused ?? [])).toEqual([]);
    });
    test("nothing moves when less motion is asked for", () => {
      expect(loadsOf(walked).flatMap((load) => load.moving ?? [])).toEqual([]);
    });
  });
}
