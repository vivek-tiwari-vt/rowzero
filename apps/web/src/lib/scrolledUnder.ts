interface Scroller {
  clientHeight: number;
  scrollTop: number;
  isConnected: boolean;
}

/**
 * Keeps in `away` the tall scrollers of a frame that are not at their top, and says whether there is one. Small
 * scrollers do not count; one that left the page is forgotten.
 */
export function trackScrolled<T extends Scroller>(away: Set<T>, scrolled: T, frameHeight: number): boolean {
  if (scrolled.clientHeight >= frameHeight * 0.8) {
    if (scrolled.scrollTop > 0) away.add(scrolled);
    else away.delete(scrolled);
  }
  for (const one of away) if (!one.isConnected) away.delete(one);
  return away.size > 0;
}
