import { fetchAssetFile, fetchPublicFile, ingestFile } from "@/lib/api/client";
import { useAction } from "./useAction";

/** The ingest route only uses this as the name the workspace would get; nothing is stored. */
const INGEST_SLUG = "new_workspace";

/** Posts an uploaded file, or fetches a sample first (a table from this app, a picture from the API's assets). Resolves with the file too, which Launch sends again. */
async function ingestInput(input: File | string) {
  const file = typeof input !== "string" ? input : input.startsWith("/samples/") ? await fetchPublicFile(input) : await fetchAssetFile(input);
  return { file, response: await ingestFile(INGEST_SLUG, file) };
}

export const useConnectIngest = () => useAction(ingestInput);
