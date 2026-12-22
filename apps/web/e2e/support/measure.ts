import type { Density } from "./walked";

/*
 * Functions that run inside the page, so each is self-contained.
 */

/** Words, figures, controls, charts and amber buttons on screen. A word has a letter and no digit; a figure has a digit. */
export function measureDensity(): Density {
  const onScreen = (element: Element, rect: DOMRect) => {
    let { left, right, top, bottom } = rect;
    for (let at: Element | null = element; at && at !== document.body; at = at.parentElement) {
      const css = getComputedStyle(at);
      // Words for screen readers only are clipped to one pixel.
      if (css.clip === "rect(0px, 0px, 0px, 0px)" || (css.position === "absolute" && (at as HTMLElement).offsetWidth <= 1 && (at as HTMLElement).offsetHeight <= 1)) return false;
      if (css.display === "inline") continue;
      const edge = at.getBoundingClientRect();
      if (css.overflowX !== "visible") [left, right] = [Math.max(left, edge.left), Math.min(right, edge.right)];
      if (css.overflowY !== "visible") [top, bottom] = [Math.max(top, edge.top), Math.min(bottom, edge.bottom)];
    }
    return Math.min(right, innerWidth) - Math.max(left, 0) > 1 && Math.min(bottom, innerHeight) - Math.max(top, 0) > 1;
  };
  const visible = (element: Element) =>
    element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && !element.closest("nextjs-portal, [inert]") && onScreen(element, element.getBoundingClientRect());

  let words = 0;
  let figures = 0;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement!;
    if (parent.closest("script, style, noscript, select, nextjs-portal") || !parent.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    if (![...range.getClientRects()].some((rect) => onScreen(parent, rect))) continue;
    for (const token of (node.textContent ?? "").split(/\s+/)) {
      if (/\d/.test(token)) figures++;
      else if (/\p{L}/u.test(token)) words++;
    }
  }

  const all = [...document.body.querySelectorAll("*")];
  const clickable = all.filter((element) => element.matches("button:not(:disabled), a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab], [role=switch], [role=slider]") && !element.matches("[data-mark]") && visible(element)).length;
  // The marks of a chart are walked as one control.
  const drawings = new Set(all.filter((element) => element.matches("button[data-mark]") && visible(element)).map((element) => element.closest("[data-marks]") ?? element)).size;
  // A chart is a chart card, or a drawing of its own outside any card. The top edge of one below the fold is not.
  const shows = (element: Element) => visible(element) && innerHeight - element.getBoundingClientRect().top > 48;
  const drawn = "figure[data-chart], [data-plot], [data-drawing]";
  const charts = all.filter((element) => element.matches(drawn) && !element.parentElement!.closest(drawn) && shows(element)).length;
  const probe = document.body.appendChild(document.createElement("i"));
  probe.style.color = "var(--action)";
  const amberColour = getComputedStyle(probe).color;
  probe.remove();
  const amber = all.filter((element) => element.matches("button, a") && getComputedStyle(element).backgroundColor === amberColour && visible(element)).length;
  return { words, figures, clickable: clickable + drawings, charts, amber };
}

/** What scrolls sideways: the document, or a scroller as large as the page's column. */
export function sidewaysNow(): string[] {
  const found: string[] = [];
  const by = document.documentElement.scrollWidth - innerWidth;
  if (by > 1) found.push(`at ${innerWidth} px the document is ${by} px too wide`);
  for (const element of document.body.querySelectorAll("*")) {
    if (element.clientHeight < innerHeight / 2) continue;
    const { overflowX, overflowY } = getComputedStyle(element);
    // <main> scrolls down and hides sideways: what is too wide there is cut off.
    if (!/auto|scroll/.test(overflowX) && !(overflowX === "hidden" && /auto|scroll/.test(overflowY))) continue;
    const over = element.scrollWidth - element.clientWidth;
    if (over > 1) found.push(`at ${innerWidth} px ${element.tagName.toLowerCase()}.${element.className} is ${over} px too wide`);
  }
  return found;
}

/** The focused element if nothing about it, or about what holds it, changes when the focus leaves. */
export function unfocusedNow(): string | null {
  const element = document.activeElement as HTMLElement | null;
  if (!element || element === document.body || element.closest("nextjs-portal")) return null;
  const look = () =>
    [element, element.parentElement!]
      .map((one) => {
        const css = getComputedStyle(one);
        return [css.outlineStyle, css.outlineWidth, css.outlineColor, css.boxShadow, css.borderColor, css.backgroundColor, css.textDecorationLine].join();
      })
      .join() + getComputedStyle(element, "::after").boxShadow;
  const focused = look();
  element.blur();
  const left = look();
  element.focus({ preventScroll: true });
  return focused === left ? `${element.tagName.toLowerCase()} "${(element.textContent || element.getAttribute("aria-label") || "").trim().slice(0, 40)}"` : null;
}

/** Controls whose spoken name leaves out words that are shown on them, so they cannot be pressed by voice. */
export function misnamedNow(): string[] {
  const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  return [...document.body.querySelectorAll<HTMLElement>("button[aria-label], a[aria-label], [role=button][aria-label], [role=tab][aria-label]")].flatMap((control) => {
    const name = ` ${plain(control.getAttribute("aria-label")!)} `;
    const missing: string[] = [];
    const walker = document.createTreeWalker(control, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const words = plain(node.textContent ?? "");
      const isShown = node.parentElement!.offsetWidth > 1 && node.parentElement!.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
      if (words && isShown && !name.includes(` ${words} `)) missing.push(words);
    }
    return missing.length ? [`the name "${control.getAttribute("aria-label")}" leaves out "${missing.join('", "')}"`] : [];
  });
}

/** Animations still running although less motion was asked for. */
export function movingNow(): string[] {
  return document
    .getAnimations()
    .filter((animation) => animation.playState === "running" && Number(animation.effect?.getComputedTiming().activeDuration) > 10)
    .map((animation) => {
      const target = (animation.effect as KeyframeEffect).target;
      return `${target?.tagName.toLowerCase()}.${target?.getAttribute("class")}`;
    });
}
