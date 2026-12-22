import { useEffect, useRef } from "react";

/** Calls `run` when `value` changes. Not on first render. */
export function useOnChange(value: unknown, run: () => void) {
  const previous = useRef(value);
  useEffect(() => {
    if (Object.is(previous.current, value)) return;
    previous.current = value;
    run();
  });
}
