import { fetchAssetFile, ingestFile } from "@/lib/api/client";
import { useAction } from "./useAction";

/** The ingest route only uses this as the name the workspace would get; nothing is stored. */
const INGEST_SLUG = "new_workspace";

/** Posts an uploaded file, or fetches a sample from the API's assets first. Resolves with the file too, which Launch sends again. */
async function ingestInput(input: File | string) {
  const file = typeof input === "string" ? await fetchAssetFile(input) : input;
  return { file, response: await ingestFile(INGEST_SLUG, file) };
}

export const useConnectIngest = () => useAction(ingestInput);
