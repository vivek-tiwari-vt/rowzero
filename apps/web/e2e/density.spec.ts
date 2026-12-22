import { expect, test } from "@playwright/test";
import { PAGES, type Kind } from "./support/pages";
import { loadsOf } from "./support/walked";

type Range = readonly [least: number, most: number];
/** The table of docs/03 1.1. */
const TABLE: Record<Kind, { words: Range; figures: Range; clickable: Range; charts: Range }> = {
  overview: { words: [160, 340], figures: [25, 90], clickable: [0, 45], charts: [3, 6] },
  build: { words: [160, 340], figures: [15, 90], clickable: [0, 45], charts: [1, 3] },
  table: { words: [160, 360], figures: [40, 120], clickable: [0, 45], charts: [2, 4] },
  decision: { words: [140, 320], figures: [15, 70], clickable: [0, 45], charts: [1, 3] },
  public: { words: [60, 240], figures: [5, 40], clickable: [0, 25], charts: [1, 3] },
  reading: { words: [60, 280], figures: [0, 40], clickable: [0, 25], charts: [0, 1] },
};

for (const walked of PAGES) {
  test(`${walked.path}: as full as docs/03 1.1 says`, () => {
    const outside: string[] = [];
    for (const { theme, density } of loadsOf(walked)) {
      if (!density) continue;
      if (density.amber > 1) outside.push(`${theme}: ${density.amber} amber buttons`);
      if (!walked.kind) continue;
      for (const [what, [least, most]] of Object.entries(TABLE[walked.kind])) {
        const count = density[what as keyof typeof TABLE.public];
        if (count < least || count > most) outside.push(`${theme}: ${count} ${what}, wants ${least} to ${most}`);
      }
    }
    expect(outside).toEqual([]);
  });
}
