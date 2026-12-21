import { useEffect, useRef } from "react";
import { shortcutName } from "@/lib/shortcuts";

export type ShortcutMap = Record<string, (event: KeyboardEvent) => void>;

const TYPING = "input, textarea, select, [contenteditable]:not([contenteditable='false'])";
// Space and Enter belong to a focused control; the shortcut must not steal them from it.
const ACTIVATES = "button, a[href], summary, [role='button'], [role='tab'], [role='menuitem'], [role='option']";

/** Keyboard shortcuts keyed by name (`space`, `enter`, `escape`, `j`, `?`). Ignored while typing or with Ctrl/Cmd/Alt held.
 * With `first`, the handlers run before every other shortcut and those others do not see the key. */
export function useShortcuts(map: ShortcutMap, enabled = true, first = false) {
  const latest = useRef(map);
  useEffect(() => {
    latest.current = map;
  }, [map]);

  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest(TYPING)) return;
      const name = shortcutName(event);
      if (name === null) return;
      if ((name === "space" || name === "enter") && target?.closest(ACTIVATES)) return;
      const handler = latest.current[name];
      if (!handler) return;
      event.preventDefault();
      handler(event);
    };
    window.addEventListener("keydown", onKeyDown, first);
    return () => window.removeEventListener("keydown", onKeyDown, first);
  }, [enabled, first]);
}
