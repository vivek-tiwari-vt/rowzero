import { listWaiting } from "@/lib/api/client";
import { useLoad } from "./useLoad";
import { useReloadOn } from "./useRecord";

/** What waits for a person in `slug`, however old. Asked again when `signal` changes, at most once a second. */
export function useHomeWaiting(slug: string, signal: string) {
  const load = useLoad(() => listWaiting(slug), slug);
  useReloadOn(signal, load.reload, 1000);
  return load;
}
