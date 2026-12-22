import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// Teaches tailwind-merge the replaced type scale, so `text-dense` and `text-muted` do not cancel each other.
const merge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [{ text: ["micro", "dense", "base", "title", "lede", "figure", "hero", "display"] }],
      // Without these, `w-full w-badge` both stay and the wider one wins.
      w: [{ w: ["rail", "inspector", "menu", "switcher", "badge", "notify", "guide"] }],
      h: [{ h: ["pill", "control", "row", "toolbar", "bar", "band", "toast", "dvh", "track"] }],
      "max-h": [{ "max-h": ["notify", "search"] }],
      "max-w": [{ "max-w": ["prose", "menu", "modal", "search", "narrow", "layer", "form", "page", "site"] }],
      p: [{ p: ["card"] }],
      size: [{ size: ["dot"] }],
    },
  },
});

export const cn = (...inputs: ClassValue[]) => merge(clsx(inputs));
