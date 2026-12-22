import type { Page } from "@playwright/test";

export const FINISH_RULES = [
  "sideways", "cut off", "size", "overlap", "ragged row", "small target", "uneven controls", "space", "corner", "lonely word", "coloured words", "amber",
] as const;

export interface Finding {
  rule: (typeof FINISH_RULES)[number];
  where: string;
  detail: string;
}

/** Measures the open page against docs/03 section 11 and returns what breaks a rule. Self-contained: it runs inside the page. */
export function auditFinish(): Finding[] {
  const found: Finding[] = [];
  const say = (rule: Finding["rule"], element: Element, detail: string) => found.push({ rule, where: nameOf(element), detail });
  const nameOf = (element: Element) => {
    const card = element.closest("figure, section, [role=dialog], nav, header");
    const near = card && (card.getAttribute("aria-label") || card.querySelector("h1,h2,h3")?.textContent || card.tagName.toLowerCase());
    return `${element.tagName.toLowerCase()} "${(element.textContent || element.getAttribute("aria-label") || "").trim().slice(0, 40)}"${near ? ` in "${near.trim().slice(0, 40)}"` : ""}`;
  };
  // Words for screen readers only are clipped to one pixel, on the element or around it.
  const isClipped = (element: Element) => { for (let at: Element | null = element; at && at !== document.body; at = at.parentElement) { const css = getComputedStyle(at); if (css.clip === "rect(0px, 0px, 0px, 0px)" || (css.position === "absolute" && (at as HTMLElement).offsetWidth <= 1 && (at as HTMLElement).offsetHeight <= 1)) return true; } return false; };
  const seen = (element: Element) => element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && !element.closest("[data-finish-skip], nextjs-portal") && !isClipped(element);
  const all = [...document.body.querySelectorAll("*")].filter(seen);
  const box = (element: Element) => element.getBoundingClientRect();
  const style = (element: Element) => getComputedStyle(element);
  const phone = innerWidth < 768;

  // The part of a line that is really painted: clamped and cut-off words leave boxes behind that nobody sees.
  const shown = (element: Element, line: DOMRect) => {
    let { left, right, top, bottom } = line;
    for (let at: Element | null = element; at && at !== document.body; at = at.parentElement) {
      const css = getComputedStyle(at);
      if (css.display === "inline") continue;
      const edge = at.getBoundingClientRect();
      if (css.overflowX !== "visible") [left, right] = [Math.max(left, edge.left), Math.min(right, edge.right)];
      if (css.overflowY !== "visible") [top, bottom] = [Math.max(top, edge.top), Math.min(bottom, edge.bottom)];
    }
    return { left, right, top, bottom };
  };

  // Leaves that carry words, with the box of the words themselves.
  const words = all.flatMap((element) => {
    if (![...element.childNodes].some((node) => node.nodeType === 3 && node.textContent?.trim())) return [];
    const range = document.createRange();
    range.selectNodeContents(element);
    return [{ element, lines: [...range.getClientRects()].map((line) => shown(element, line)).filter((line) => line.right - line.left > 1 && line.bottom - line.top > 1) }];
  });

  if (document.documentElement.scrollWidth > innerWidth + 1) say("sideways", document.body, `${document.documentElement.scrollWidth - innerWidth} px too wide`);

  // The app's pages scroll inside <main>, which cuts off what is too wide without the document growing.
  for (const main of document.querySelectorAll("main"))
    if (style(main).overflowX !== "visible" && main.scrollWidth > main.clientWidth + 1) say("sideways", main, `${main.scrollWidth - main.clientWidth} px too wide`);

  for (const { element } of words) {
    const css = style(element);
    const cut = css.overflowX === "hidden" && element.scrollWidth > element.clientWidth + 1;
    const clamped = !["", "none"].includes(css.getPropertyValue("-webkit-line-clamp")) && element.scrollHeight > element.clientHeight + 1;
    if ((cut || clamped) && !element.getAttribute("aria-label") && !element.closest("[title], [data-mark]")) say("cut off", element, "cut-off words with no way to read the rest");
    if (![12, 13, 15, 17, 18, 26, 30, 52].includes(Math.round(parseFloat(css.fontSize) * 10) / 10)) say("size", element, `text of ${css.fontSize}`);
  }

  // Words on top of each other, inside one card.
  const cards = [...new Set(words.map((word) => word.element.closest("figure, [data-card], nav, header, table, form")).filter(Boolean))];
  for (const card of cards) {
    const lines = words.filter((word) => card!.contains(word.element)).flatMap((word) => word.lines.map((line) => ({ element: word.element, line })));
    for (let a = 0; a < lines.length; a++)
      for (let b = a + 1; b < lines.length; b++) {
        if (lines[a]!.element.contains(lines[b]!.element) || lines[b]!.element.contains(lines[a]!.element)) continue;
        const [p, q] = [lines[a]!.line, lines[b]!.line];
        const over = Math.min(p.right, q.right) - Math.max(p.left, q.left);
        const down = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
        // Line boxes are taller than their letters, so a little overlap downwards is nothing.
        if (over > 2 && down > 5) say("overlap", lines[a]!.element, `on top of "${(lines[b]!.element.textContent ?? "").trim().slice(0, 30)}"`);
      }
  }

  // Cards of one grid row end together.
  for (const grid of all.filter((element) => style(element).display === "grid" && element.children.length > 1)) {
    const rows = new Map<number, Element[]>();
    for (const child of [...grid.children].filter((item) => seen(item) && item.matches("figure, [data-card]"))) {
      const top = Math.round(box(child).top);
      rows.set(top, [...(rows.get(top) ?? []), child]);
    }
    for (const row of rows.values()) {
      const ends = row.map((item) => box(item).bottom);
      if (Math.max(...ends) - Math.min(...ends) > 1) say("ragged row", row[0]!, `cards end ${Math.round(Math.max(...ends) - Math.min(...ends))} px apart`);
    }
  }

  // Controls: big enough, and equally high beside each other.
  const controls = all.filter((element) => element.matches("button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab], [role=switch], [role=slider]"));
  for (const control of controls) {
    // As laid out: a message behind another in the stack is drawn smaller until it can be reached.
    const { width, height } = control instanceof HTMLElement ? { width: control.offsetWidth, height: control.offsetHeight } : box(control);
    const mark = control.closest("[data-mark]") || control.closest("svg");
    const inText = control.matches("a, button") && style(control).display === "inline";
    const after = getComputedStyle(control, "::after");
    const grow = after.content !== "none" && after.position === "absolute" ? -2 * Math.min(0, parseFloat(after.top) || 0) : 0;
    const least = mark ? 24 : phone ? 44 : 32;
    if (!inText && !mark && (height + grow < least - 0.5 || width + grow < least - 0.5)) say("small target", control, `${Math.round(width)} by ${Math.round(height)}, needs ${least}`);
  }
  for (const row of new Set(controls.map((control) => control.parentElement!))) {
    const high = [...row.children].filter((item) => controls.includes(item) && item.matches("button, input, select") && !item.matches("[data-mark], [type=checkbox], [type=radio], [role=switch]"));
    const same = high.filter((item) => Math.abs(box(item).top + box(item).height / 2 - box(high[0]!).top - box(high[0]!).height / 2) < 12);
    const heights = same.map((item) => Math.round(box(item).height));
    if (new Set(heights).size > 1) say("uneven controls", row, heights.join(", "));
  }

  // Spaces from the scale, corners concentric.
  const scale = [0, 1, 2, 4, 8, 12, 16, 24, 32, 48, 72];
  for (const element of all.filter((item) => !item.closest("svg, [data-plot], .katex"))) {
    const css = style(element);
    for (const side of ["paddingTop", "paddingLeft", "rowGap", "columnGap"] as const) {
      const value = parseFloat(css[side]);
      if (Number.isFinite(value) && !scale.some((step) => Math.abs(step - value) < 0.6)) say("space", element, `${side} ${css[side]}`);
    }
    const parent = element.parentElement;
    const [inner, outer] = [parseFloat(css.borderTopLeftRadius), parent ? parseFloat(style(parent).borderTopLeftRadius) : 0];
    if (parent && inner > 0 && outer > 0 && outer < 100 && inner < 100) {
      const inset = Math.min(box(element).left - box(parent).left, box(element).top - box(parent).top);
      if (inset >= 0 && inset < outer && inner > outer - inset + 1.5 && box(element).width > box(parent).width * 0.5) say("corner", element, `${inner} inside ${outer} with ${Math.round(inset)} between`);
    }
  }

  // A heading's last line is not one short word.
  for (const { element, lines } of words.filter((word) => word.element.matches("h1, h2, h3"))) {
    const tops = [...new Set(lines.map((line) => Math.round(line.top)))];
    if (tops.length < 2) continue;
    const width = (top: number) => lines.filter((line) => Math.round(line.top) === top).reduce((sum, line) => sum + line.right - line.left, 0);
    if (width(tops.at(-1)!) < 0.18 * Math.max(...tops.map(width))) say("lonely word", element, "the last line is one short word");
  }

  // Words never wear a data colour, and amber is asked for once.
  const probe = document.body.appendChild(document.createElement("i"));
  const real = (name: string) => ((probe.style.color = `var(--${name})`), getComputedStyle(probe).color);
  const data = new Set([1, 2, 3, 4, 5, 6].map((step) => real(`series-${step}`)));
  const amber = real("action");
  probe.remove();
  for (const { element } of words) if (data.has(style(element).color)) say("coloured words", element, style(element).color);
  const asked = all.filter((element) => element.matches("button, a") && style(element).backgroundColor === amber && box(element).top < innerHeight && box(element).bottom > 0);
  if (asked.length > 1) say("amber", asked[1]!, `${asked.length} amber buttons on screen`);
  return found;
}

/**
 * The audit of the whole page. Words are only compared where they are painted, so the window is first made as tall as
 * what scrolls; "amber" is about one screen and is taken before that.
 */
export async function auditWhole(page: Page, settle: () => Promise<void> = async () => {}): Promise<Finding[]> {
  const size = page.viewportSize()!;
  const amber = (await page.evaluate(auditFinish)).filter((one) => one.rule === "amber");
  // Whatever scrolls, at any depth: beside a side panel it is not <main> but a box inside it.
  const tall = await page.evaluate(() => {
    const hidden = [...document.body.querySelectorAll("*")]
      .filter((one) => one.clientHeight >= innerHeight / 2 && /auto|scroll/.test(getComputedStyle(one).overflowY))
      .map((one) => one.scrollHeight - one.clientHeight);
    return Math.ceil(Math.max(document.documentElement.scrollHeight, innerHeight + Math.max(0, ...hidden)));
  });
  await page.setViewportSize({ width: size.width, height: Math.min(Math.max(size.height, tall), 9000) });
  await settle();
  const rest = (await page.evaluate(auditFinish)).filter((one) => one.rule !== "amber");
  await page.setViewportSize(size);
  return [...rest, ...amber];
}
