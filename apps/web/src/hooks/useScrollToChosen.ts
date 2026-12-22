import { useEffect, useRef } from "react";

/** Brings the returned element into view inside its list when it becomes the chosen one. */
export function useScrollToChosen<T extends HTMLElement>(chosen: boolean) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (chosen) ref.current?.scrollIntoView({ block: "nearest" });
  }, [chosen]);
  return ref;
}
