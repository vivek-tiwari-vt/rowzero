import { useEffect, useRef } from "react";

/** Focus goes to the tour's Next button when it opens, and back to the top bar's Guide button when it ends. */
export function useGuideFocus(open: boolean) {
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open) document.querySelector<HTMLElement>("[data-guide-next]")?.focus();
    else if (wasOpen.current) document.querySelector<HTMLElement>("[data-guide-button]")?.focus();
    wasOpen.current = open;
  }, [open]);
}
