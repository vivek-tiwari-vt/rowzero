import { listParts } from "@/lib/api/client";
import { useLoad } from "./useLoad";

/** The state of each part, asked again only when the record says one changed (`key`). No polling. */
export const useParts = (key: string) => useLoad(listParts, key);
