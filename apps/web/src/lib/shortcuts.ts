export interface KeyLike {
  key: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}

/**
 * The shortcut name for a key press, or null when it must not trigger one: Ctrl/Cmd/Alt held, or Shift held
 * on a letter. Shift stays allowed for symbols, because `?` is Shift+/. Names: `space`, `enter`, `escape`,
 * lowercase letters and the symbol itself.
 */
export function shortcutName(event: KeyLike): string | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  if (event.key === " ") return event.shiftKey ? null : "space";
  const isLetter = event.key.length === 1 && event.key.toLowerCase() !== event.key.toUpperCase();
  if (event.shiftKey && isLetter) return null;
  return event.key.toLowerCase();
}
