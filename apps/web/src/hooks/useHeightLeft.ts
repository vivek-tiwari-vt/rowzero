import { useCallback } from "react";

/** While `on`, the returned element ends inside what its page (`main`) shows, wherever on the page it starts. */
export function useHeightLeft<T extends HTMLElement>(on: boolean) {
  return useCallback(
    (node: T | null) => {
      const page = node?.closest("main");
      if (!node || !page || !on) return;
      // 48 px under it, the page column's bottom padding (`pb-12`): with less the page would scroll, the element grow
      // by what was scrolled, and the page scroll again.
      const fit = () => {
        node.style.maxHeight = `${Math.max(0, page.getBoundingClientRect().bottom - node.getBoundingClientRect().top - 48)}px`;
      };
      const sized = new ResizeObserver(fit);
      sized.observe(page);
      // Lines that come in above the grid move it down. They are watched rather than anything that grows with this
      // element, which would make the observer chase itself.
      const above = node.parentElement?.parentElement?.firstElementChild;
      if (above) sized.observe(above);
      page.addEventListener("scroll", fit, { passive: true });
      return () => {
        sized.disconnect();
        page.removeEventListener("scroll", fit);
        node.style.maxHeight = "";
      };
    },
    [on],
  );
}
