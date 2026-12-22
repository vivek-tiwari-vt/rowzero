import { useRef, useState, type UIEvent } from "react";
import { trackScrolled } from "@/lib/scrolledUnder";

/**
 * Whether something has scrolled beneath the top of the frame that gets `onScroll`. A new `key` (another page) starts
 * at the top again.
 */
export function useScrolledUnder(key = "") {
  const [at, setAt] = useState<string | null>(null);
  const away = useRef({ key, scrollers: new Set<HTMLElement>() });
  const onScroll = (event: UIEvent<HTMLElement>) => {
    if (away.current.key !== key) away.current = { key, scrollers: new Set() };
    const under = trackScrolled(away.current.scrollers, event.target as HTMLElement, event.currentTarget.clientHeight);
    setAt(under ? key : null);
  };
  return { under: at === key, onScroll };
}
