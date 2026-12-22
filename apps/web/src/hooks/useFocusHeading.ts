import { useRef } from "react";
import { useOnChange } from "./useOnChange";

/** When the view inside the returned element is replaced, focus goes to its heading: what was pressed is gone. */
export function useFocusHeading<T extends HTMLElement>(view: string) {
  const ref = useRef<T>(null);
  useOnChange(view, () => {
    const heading = ref.current?.querySelector("h1");
    if (!heading) return;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  });
  return ref;
}
