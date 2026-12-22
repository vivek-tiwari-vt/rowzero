import { usePathname, useSearchParams } from "next/navigation";
import { useCallback } from "react";
import { addressWith, openStep } from "@/lib/address";

/** Writes choices into the address in place: no new history entry, no server round trip. */
export function useKeepInAddress() {
  return useCallback((changes: Readonly<Record<string, string | null>>) => {
    window.history.replaceState(null, "", addressWith(window.location.href, changes));
  }, []);
}

/**
 * What is open, held in the address under `name`. Opening from closed adds a history entry, so Back closes it;
 * moving on to another and closing take its place. Pass `missing` when what the address names is not there.
 */
export function useOpenInAddress(name: string) {
  const open = useSearchParams().get(name);
  const page = usePathname();
  const set = useCallback(
    (next: string | null | ((now: string | null) => string | null), missing = false) => {
      // Read at the time of the call: after an await the render's value may be old.
      const { href, pathname } = window.location;
      const now = new URL(href).searchParams.get(name);
      const value = typeof next === "function" ? next(now) : next;
      const step = openStep(pathname, page, now, value, missing);
      if (step) window.history[`${step}State`](null, "", addressWith(href, { [name]: value }));
    },
    [name, page],
  );
  return [open, set] as const;
}
