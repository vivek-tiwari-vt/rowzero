import { useEffect } from "react";
import { askAi, getAiCard, sendThumbs } from "@/lib/api/client";
import type { Thumbs } from "@/lib/api/types";
import { useAction } from "./useAction";
import { useLoad } from "./useLoad";
import { useLater } from "./useWorkspaceStream";

/** The page for users of an open AI: what it is, asking it, and a thumb. */
export function useAiCard(slug: string) {
  const load = useLoad(() => getAiCard(slug), slug);
  const { data, error, reload } = load;
  const later = useLater();
  useEffect(() => {
    if (data?.awake === "waking") later(5000, () => void reload(), true);
  }, [data, error, later, reload]);
  const ask = useAction(async (question: string) => ({ question, ...(await askAi(slug, question)) }));
  const thumbs = useAction(async (body: Thumbs) => {
    await sendThumbs(slug, body);
    return body;
  });
  return { card: data?.slug === slug ? data : null, error, reload, ask, thumbs };
}
