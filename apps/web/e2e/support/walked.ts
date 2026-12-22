import { readFileSync } from "node:fs";
import path from "node:path";
import type { Finding } from "./finish";
import type { Walked } from "./pages";

export type Theme = "light" | "dark";
export const THEMES: readonly Theme[] = ["light", "dark"];

/** What is on screen at 1440 by 900 without scrolling (docs/03 1.1). */
export interface Density {
  words: number;
  figures: number;
  clickable: number;
  charts: number;
  amber: number;
}

/** One load of one page. */
export interface Load {
  theme: Theme;
  width: number;
  finish: Finding[];
  shift: number;
  errors: string[];
  failed: string[];
  foreign: string[];
  /** Why the page could not be measured in full: another status, never settled, or a crash. */
  broken?: string;
  /** Desktop only, from here on. */
  axe?: string[];
  h1?: number;
  sideways?: string[];
  unfocused?: string[];
  moving?: string[];
  density?: Density;
}

export const walkedFile = (page: Walked) => path.join(process.env.E2E_RUN_DIR!, `walk${page.path.replaceAll("/", "_") || "_"}.json`);
export const loadsOf = (page: Walked) => JSON.parse(readFileSync(walkedFile(page), "utf8")) as Load[];
