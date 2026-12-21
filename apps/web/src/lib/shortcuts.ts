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

export interface ShortcutInfo {
  /** The name `shortcutName` gives the key press, and the key of the handler map in `useShortcuts`. */
  names: readonly string[];
  /** What is printed on the keycaps. */
  keys: readonly string[];
  action: string;
}

/** Every shortcut the app binds, in the order the shortcuts modal lists them. */
export const SHORTCUTS: readonly ShortcutInfo[] = [
  { names: ["space"], keys: ["Space"], action: "Play or pause the stream" },
  { names: ["b"], keys: ["B"], action: "Inject drift burst" },
  { names: ["j", "k"], keys: ["J", "K"], action: "Next or previous row" },
  { names: ["enter"], keys: ["Enter"], action: "Approve the recommended action" },
  { names: ["o"], keys: ["O"], action: "Open the Teach form" },
  { names: ["f"], keys: ["F"], action: "Run forensics" },
  { names: ["n"], keys: ["N"], action: "Open notifications" },
  { names: ["?"], keys: ["?"], action: "Show shortcuts" },
  { names: ["escape"], keys: ["Esc"], action: "Close" },
];
